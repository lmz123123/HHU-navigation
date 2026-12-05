#include "nav/planner.hpp"
#include "nav/algo.hpp"
#include "nav/dijkstra.hpp"
#include "nav/waypoint_order.hpp"

namespace nav {
namespace {

/// 检查规划请求里的地点 id，策略枚举和途经点是否合法。
///
/// # Arguments
/// - `place_count`: 地点总数。
/// - `req`: 规划请求。
///
/// # Returns
/// 合法返回 `none()`，否则返回对应的错误码。
option<plan_failure> validate_request(uint32_t place_count, const plan_request &req) noexcept {
  if (req.start.value >= place_count || req.end.value >= place_count ||
      static_cast<uint32_t>(req.policy.mode) > static_cast<uint32_t>(travel_mode::bike) ||
      static_cast<uint32_t>(req.policy.preference) > static_cast<uint32_t>(route_preference::accessible_smooth) ||
      static_cast<uint32_t>(req.order) > static_cast<uint32_t>(waypoint_order::optimal)) {
    return option<plan_failure>::make_some(plan_failure::invalid_input);
  }
  if (req.waypoints.count > max_waypoints) {
    return option<plan_failure>::make_some(plan_failure::too_many_waypoints);
  }

  // seen_mask 的第 id 位记录该途经点是否出现过，顺便一起检查越界和与起终点重合。
  uint32_t seen_mask = 0u;
  for (place_id stop : req.waypoints) {
    if (stop.value >= place_count) {
      return option<plan_failure>::make_some(plan_failure::invalid_input);
    }
    if (stop == req.start || stop == req.end) {
      return option<plan_failure>::make_some(plan_failure::waypoint_matches_endpoint);
    }
    const uint32_t bit = 1u << stop.value;
    if ((seen_mask & bit) != 0u) {
      return option<plan_failure>::make_some(plan_failure::duplicate_waypoint);
    }
    seen_mask |= bit;
  }
  return option<plan_failure>::none();
}

/// 从最短路树回溯出这一段的路线，追加进 `route` 并累加距离和耗时。
///
/// # Arguments
/// - `tree`: 本段起点对应的最短路树。
/// - `destination`: 本段终点。
/// - `route`: 输出路线。
///
/// # Returns
/// 可达返回 `true`，不可达返回 `false`。
bool append_leg(const shortest_path_tree &tree, place_id destination, planned_route &route) noexcept {
  if (tree.cost_to[destination.value].is_unreachable())
    return false;

  // 从终点沿 incoming 倒推回起点，再翻转成正向路段。
  fixed_vec<route_segment, max_path_edges_per_leg> leg{};
  for (place_id at = destination; at != tree.origin;) {
    const route_segment seg = tree.incoming[at.value];
    leg.push(seg);
    at = seg.from;
  }
  reverse(leg.begin(), leg.end());

  for (const route_segment &seg : leg) {
    route.segments.push(seg);
    route.totals.total_distance += seg.distance;
    route.totals.travel_time += seg.travel_time;
  }
  return true;
}

} // namespace

/// 执行一次完整的路线规划，返回拼接好的路段和总耗时。
///
/// # Arguments
/// - `catalog`: 校园地图数据。
/// - `request`: 规划请求。
///
/// # Returns
/// 成功返回规划好的路线，失败返回错误原因。
plan_outcome plan_route(const campus_catalog &catalog, const plan_request &request) noexcept {
  if (const auto err = validate_request(catalog.place_stops.count, request); err.is_some()) {
    return plan_outcome::make_err(err.value());
  }

  // 先对起点和每个途经点各跑一次 Dijkstra（最多 6 棵树），后面排序和拼路线都直接查表。
  const graph network = build_graph(catalog, request.policy, request.closures);
  shortest_path_tree key_trees[max_legs];
  key_trees[0] = dijkstra_solve(network, request.start);
  for (uint32_t i = 0u; i < request.waypoints.count; ++i) {
    key_trees[1u + i] = dijkstra_solve(network, request.waypoints[i]);
  }

  // 默认按输入顺序走。如果选了“自动最优”且途经点不止 1 个，就重新排序。
  auto active = ordered_waypoints::in_input_order(request.waypoints);
  if (request.order == waypoint_order::optimal && request.waypoints.count > 1u) {
    const auto ordered = optimize_waypoint_order(key_trees, request.waypoints, request.end);
    if (ordered.is_none()) {
      return plan_outcome::make_err(plan_failure::unreachable);
    }
    active = ordered.value();
  }

  planned_route route{};
  route.ordered_waypoints = active.places;

  // 一段段拼出完整路线，顺便把每个途经点的停留时间（比如食堂吃饭）加进去。
  uint32_t current_tree_slot = 0u;
  for (uint32_t leg = 0u; leg <= active.places.count; ++leg) {
    const bool is_waypoint_leg = leg < active.places.count;
    const place_id target = is_waypoint_leg ? active.places[leg] : request.end;

    if (!append_leg(key_trees[current_tree_slot], target, route)) {
      return plan_outcome::make_err(plan_failure::unreachable);
    }
    if (is_waypoint_leg) {
      route.totals.waypoint_stop_time += catalog.place_stops[target.value];
      current_tree_slot = active.tree_slots[leg];
    }
  }

  return plan_outcome::make_ok(route);
}

} // namespace nav
