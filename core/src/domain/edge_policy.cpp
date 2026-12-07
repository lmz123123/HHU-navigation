#include "nav/algo.hpp"
#include "nav/graph.hpp"

namespace nav {
namespace {

inline constexpr uint32_t walk_speed_cm_s = 125u;
inline constexpr uint32_t bike_speed_cm_s = 420u;
inline constexpr uint32_t library_walk_bonus_cap = 2500u;

constexpr uint32_t ceil_div(uint32_t dividend, uint32_t divisor) noexcept {
  return dividend / divisor + static_cast<uint32_t>(dividend % divisor != 0u);
}

seconds compute_travel_time(centimeters distance, seconds delay, travel_mode mode) noexcept {
  const uint32_t speed = (mode == travel_mode::bike) ? bike_speed_cm_s : walk_speed_cm_s;
  return {ceil_div(distance.value, speed) + delay.value};
}

route_weight compute_edge_weight(const road_info &road, place_id target, option<place_id> library_id,
                                 routing_policy policy) noexcept {
  uint32_t weight = road.distance.value;

  if (policy.preference == route_preference::accessible_smooth && road.kind == road_class::minor_path) {
    weight += weight / 5u;
  }

  if (policy.mode == travel_mode::walk && library_id.contains(target)) {
    weight -= min(weight / 2u, library_walk_bonus_cap);
  }
  return {weight};
}

}

option<edge_metrics> evaluate_edge(const road_info &road, directed_edge edge, option<place_id> library_id,
                                   routing_policy policy, const place_bitset (&blocked)[max_places]) noexcept {
  const bool forbidden_for_bike = (policy.mode == travel_mode::bike) &&
                                  (road.kind != road_class::main_avenue || road.surface == road_surface::stairs);
  const bool forbidden_for_accessible =
      (policy.preference == route_preference::accessible_smooth) && (road.surface == road_surface::stairs);

  if (blocked[edge.from.value].test(edge.to.value) || forbidden_for_bike || forbidden_for_accessible) {
    return option<edge_metrics>::none();
  }

  const uint32_t library_visit =
      static_cast<uint32_t>(policy.mode == travel_mode::bike && library_id.contains(edge.to));
  return option<edge_metrics>::make_some({compute_travel_time(road.distance, road.fixed_delay, policy.mode),
                                          {library_visit, compute_edge_weight(road, edge.to, library_id, policy)}});
}

}
