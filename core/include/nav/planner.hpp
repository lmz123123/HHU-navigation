#ifndef nav_planner_hpp
#define nav_planner_hpp

#include "nav/campus_catalog.hpp"

#include <expected>

namespace nav
{

/// 路线规划请求（不含指针，直接放进 WASM 线性内存供前端填写）。
/// `blocked[u]` 的第 `v` 位为 1 表示有向边 `u -> v` 临时封路。
struct plan_request
{
    place_id start;
    place_id end;
    routing_policy policy;
    waypoint_order order;
    waypoint_list waypoints;
    place_bitset blocked[max_places];
};

struct planned_route
{
    route_totals totals;
    waypoint_list ordered_waypoints;
    fixed_vec<route_segment, max_route_segments> segments;
};

enum class plan_failure : uint32_t
{
    unreachable = 0u,
    invalid_input = 1u,
    too_many_waypoints = 2u,
    duplicate_waypoint = 3u,
    waypoint_matches_endpoint = 4u
};

using plan_outcome = std::expected<planned_route, plan_failure>;

plan_outcome plan_route(const campus_catalog &catalog, const plan_request &request) noexcept;

} // namespace nav

#endif
