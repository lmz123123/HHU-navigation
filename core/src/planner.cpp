#include "planner.hpp"
#include "dijkstra.hpp"
#include "waypoint_order.hpp"

#include <algorithm>
#include <memory>
#include <vector>

namespace nav
{
namespace
{

/// 从最短路树回溯出这一段的路线，追加到 `segments`（调用前已确保可达）。
void append_leg(const shortest_path_tree &tree, place_id destination, std::vector<route_segment> &segments)
{
    // 从终点沿 incoming 倒推回起点，头插进临时链表天然得到正向路段。
    list<route_segment> leg{};
    for (place_id at = destination; at != tree.origin;)
    {
        const road_edge *edge = tree.incoming[at];
        leg.push_front({edge->from, edge->to, edge->road});
        at = edge->from;
    }
    for (const route_segment &seg : leg)
    {
        segments.push_back(seg);
    }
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

        std::vector<route_segment> segments{};
        for (uint32_t i = 0u; i + 1u < stop_count; ++i)
        {
            append_leg(trees[stops[i]], stops[i + 1u], segments);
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
        out.segment_count = static_cast<uint32_t>(segments.size());
        out.segments = new route_segment[segments.size()];
        std::copy(segments.begin(), segments.end(), out.segments);
        return out;
    }

    void nav_free_route(nav::route_result *route) noexcept
    {
        delete[] route->ordered_waypoints;
        delete[] route->segments;
    }

} // extern "C"
