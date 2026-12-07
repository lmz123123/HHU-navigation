#include "nav/planner.hpp"
#include "nav/dijkstra.hpp"
#include "nav/scope_exit.hpp"
#include "nav/waypoint_order.hpp"

namespace nav
{
namespace
{

/// 检查规划请求里的地点 id 和途经点是否合法。
plan_outcome validate_request(uint32_t place_count, const plan_request &req) noexcept
{
    if (req.start >= place_count || req.end >= place_count)
    {
        return plan_outcome::invalid_input;
    }
    if (req.waypoints.count > max_waypoints)
    {
        return plan_outcome::too_many_waypoints;
    }

    // 途经点最多 5 个，直接回扫已见节点查重，不需要额外堆分配。
    for (const auto *cur = req.waypoints.head.next; cur != nullptr; cur = cur->next)
    {
        const place_id stop = cur->value;
        if (stop >= place_count)
        {
            return plan_outcome::invalid_input;
        }
        if (stop == req.start || stop == req.end)
        {
            return plan_outcome::waypoint_matches_endpoint;
        }
        for (const auto *prev = req.waypoints.head.next; prev != cur; prev = prev->next)
        {
            if (prev->value == stop)
            {
                return plan_outcome::duplicate_waypoint;
            }
        }
    }
    return plan_outcome::ok;
}

/// 从最短路树回溯出这一段的路线，直接拼接到 `route.segments` 并累加距离和耗时。
bool append_leg(const shortest_path_tree &tree, place_id destination, planned_route &route) noexcept
{
    if (tree.cost_to[destination].is_unreachable())
    {
        return false;
    }

    // 从终点沿 incoming 倒推回起点，头插进临时链表天然得到正向路段，再 O(1) 接到末尾。
    list<route_segment> leg{};
    for (place_id at = destination; at != tree.origin;)
    {
        const route_segment seg = tree.incoming[at];
        list_push_front(&leg, seg);
        route.totals.total_distance += seg.distance;
        route.totals.travel_time += seg.travel_time;
        at = seg.from;
    }
    list_concat(&route.segments, &leg);
    return true;
}

} // namespace

/// 执行一次完整的路线规划，将拼接好的路段和总耗时写入 `out`。
plan_outcome plan_route(const campus_catalog &catalog, const plan_request &request, planned_route &out) noexcept
{
    out.reset();
    if (const plan_outcome res = validate_request(catalog.place_count, request); res != plan_outcome::ok)
    {
        return res;
    }

    // 先对起点和每个途经点各跑一次 Dijkstra（最多 6 棵树），后面排序和拼路线都直接查表。
    graph network{};
    build_graph(catalog, request.policy, request.closures, network);
    scope_exit free_network{[&] { graph_free(&network); }};

    shortest_path_tree key_trees[max_waypoints + 1u]{};
    scope_exit free_trees{[&] {
        for (uint32_t i = 0u; i <= max_waypoints; ++i)
        {
            spt_free(&key_trees[i]);
        }
    }};

    dijkstra_solve(&network, request.start, &key_trees[0]);
    uint32_t wp_idx = 0u;
    for (const auto *cur = request.waypoints.head.next; cur != nullptr; cur = cur->next, ++wp_idx)
    {
        dijkstra_solve(&network, cur->value, &key_trees[1u + wp_idx]);
    }

    // 默认按输入顺序走。如果选了“自动最优”且途经点不止 1 个，就重新排序。
    ordered_waypoints active{};
    if (request.optimize_order && request.waypoints.count > 1u)
    {
        if (!optimize_waypoint_order(key_trees, &request.waypoints, request.end, &active))
        {
            return plan_outcome::unreachable;
        }
    }
    else
    {
        ordered_waypoints_from_input(&request.waypoints, &active);
    }

    out.waypoints = active;

    // 一段段拼出完整路线，顺便把每个途经点的停留时间（比如食堂吃饭）加进去。
    uint32_t current_tree_slot = 0u;
    for (uint32_t i = 0u; i < active.count; ++i)
    {
        const place_id target = active.places[i];
        if (!append_leg(key_trees[current_tree_slot], target, out))
        {
            out.reset();
            return plan_outcome::unreachable;
        }
        out.totals.waypoint_stop_time += catalog.place_stops[target];
        current_tree_slot = active.tree_slots[i];
    }

    if (!append_leg(key_trees[current_tree_slot], request.end, out))
    {
        out.reset();
        return plan_outcome::unreachable;
    }

    return plan_outcome::ok;
}

} // namespace nav
