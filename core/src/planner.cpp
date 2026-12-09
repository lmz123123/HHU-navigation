#include "planner.hpp"
#include "dijkstra.hpp"
#include "waypoint_order.hpp"

#include <algorithm>
#include <memory>

namespace nav
{
namespace
{

/// 从最短路树倒推这一段的路段，头插到 `segments` 并返回新增段数（调用前已确保可达）。
uint32_t prepend_leg(const shortest_path_tree &tree, place_id destination, list<route_segment> &segments) noexcept
{
    uint32_t count = 0u;
    for (place_id at = destination; at != tree.origin;)
    {
        const road_edge *edge = tree.incoming[at];
        segments.push_front({edge->from, edge->to, edge->road});
        ++count;
        at = edge->from;
    }
    return count;
}

} // namespace
} // namespace nav

extern "C"
{

    nav::route_result nav_plan_route(const nav::plan_request *req) noexcept
    {
        using namespace nav;

        const graph network =
            build_graph(req->place_count, {req->edges, req->edge_count}, {req->is_bike, req->prefer_smooth});

        const uint32_t stop_count = req->waypoint_count + 2u;
        auto stops = std::make_unique<place_id[]>(stop_count);
        stops[0] = req->start;
        std::copy_n(req->waypoints, req->waypoint_count, stops.get() + 1u);
        stops[stop_count - 1u] = req->end;

        // 直接按 place_id 存放起点与各途经点的最短路树。
        auto trees = std::make_unique<shortest_path_tree[]>(network.place_count);
        for (uint32_t i = 0u; i + 1u < stop_count; ++i)
        {
            trees[stops[i]] = dijkstra_solve(network, stops[i]);
        }

        if (req->optimize_order && stop_count >= 4u)
        {
            optimize_stop_order(stops.get(), stop_count, trees.get());
        }

        route_cost total_cost = route_cost::zero();
        for (uint32_t i = 0u; i + 1u < stop_count; ++i)
        {
            total_cost = total_cost + trees[stops[i]].cost_to[stops[i + 1u]];
        }
        if (total_cost.is_unreachable())
        {
            return {};
        }

        // 从最后一段往前倒推头插进单向链表，天然得到整条正向路线。
        list<route_segment> segments{};
        uint32_t segment_count = 0u;
        for (uint32_t i = stop_count - 1u; i-- > 0u;)
        {
            segment_count += prepend_leg(trees[stops[i]], stops[i + 1u], segments);
        }

        route_result out{};
        out.reachable = true;
        out.lib_visits = total_cost.library_visits;
        out.weight = total_cost.weight;
        if (req->waypoint_count > 0u)
        {
            out.waypoint_count = req->waypoint_count;
            out.ordered_waypoints = new place_id[req->waypoint_count];
            std::copy_n(stops.get() + 1u, req->waypoint_count, out.ordered_waypoints);
        }
        out.segment_count = segment_count;
        out.segments = new route_segment[segment_count];
        std::copy(segments.begin(), segments.end(), out.segments);
        return out;
    }

    void nav_free_route(nav::route_result *route) noexcept
    {
        delete[] route->ordered_waypoints;
        delete[] route->segments;
    }

} // extern "C"
