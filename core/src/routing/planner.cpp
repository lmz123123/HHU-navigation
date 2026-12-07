#include "nav/planner.hpp"
#include "nav/algo.hpp"
#include "nav/dijkstra.hpp"
#include "nav/waypoint_order.hpp"

namespace nav {
namespace {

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

  place_bitset seen{};
  for (place_id stop : req.waypoints) {
    if (stop.value >= place_count) {
      return option<plan_failure>::make_some(plan_failure::invalid_input);
    }
    if (stop == req.start || stop == req.end) {
      return option<plan_failure>::make_some(plan_failure::waypoint_matches_endpoint);
    }
    if (seen.test(stop.value)) {
      return option<plan_failure>::make_some(plan_failure::duplicate_waypoint);
    }
    seen.set(stop.value);
  }
  return option<plan_failure>::none();
}

bool append_leg(const shortest_path_tree &tree, place_id destination, planned_route &route) noexcept {
  if (tree.cost_to[destination.value].is_unreachable())
    return false;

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

}

plan_outcome plan_route(const campus_catalog &catalog, const plan_request &request) noexcept {
  if (const auto err = validate_request(catalog.place_stops.count, request); err.is_some()) {
    return plan_outcome::make_err(err.value());
  }

  const graph network = build_graph(catalog, request.policy, request.blocked);
  shortest_path_tree key_trees[max_legs];
  key_trees[0] = dijkstra_solve(network, request.start);
  for (uint32_t i = 0u; i < request.waypoints.count; ++i) {
    key_trees[1u + i] = dijkstra_solve(network, request.waypoints[i]);
  }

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

}
