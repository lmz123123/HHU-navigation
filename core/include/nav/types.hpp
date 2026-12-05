#ifndef nav_types_hpp
#define nav_types_hpp

#include "nav/algebra.hpp"

namespace nav {

inline constexpr uint32_t max_places = 128u;
inline constexpr uint32_t max_roads = 256u;
inline constexpr uint32_t max_place_degree = 8u;
inline constexpr uint32_t max_waypoints = 5u;
inline constexpr uint32_t max_legs = max_waypoints + 1u;
inline constexpr uint32_t max_path_edges_per_leg = max_places - 1u;
inline constexpr uint32_t max_route_segments = max_legs * max_path_edges_per_leg;

struct place_id_tag {};
struct road_id_tag {};
struct centimeters_tag {};
struct route_weight_tag {};
struct seconds_tag {};
struct minutes_tag {};

using place_id = strong_u32<place_id_tag>;
using road_id = strong_u32<road_id_tag>;
using centimeters = strong_u32<centimeters_tag>;
using route_weight = strong_u32<route_weight_tag>;
using seconds = strong_u32<seconds_tag>;
using minutes = strong_u32<minutes_tag>;

struct directed_edge {
  place_id from;
  place_id to;

  constexpr directed_edge reversed() const noexcept { return {to, from}; }
};

enum class road_class : uint32_t { minor_path = 0u, main_avenue = 1u };

enum class road_surface : uint32_t { level = 0u, stairs = 1u };

enum class travel_mode : uint32_t { walk = 0u, bike = 1u };

enum class route_preference : uint32_t { shortest_distance = 0u, accessible_smooth = 1u };

enum class waypoint_order : uint32_t { fixed = 0u, optimal = 1u };

struct routing_policy {
  travel_mode mode;
  route_preference preference;
};

struct road_info {
  place_id from;
  place_id to;
  centimeters distance;
  road_class kind;
  road_surface surface;
  seconds fixed_delay;
};

struct route_segment {
  place_id from;
  place_id to;
  road_id road;
  centimeters distance;
  seconds travel_time;
};

struct route_totals {
  centimeters total_distance;
  seconds travel_time;
  minutes waypoint_stop_time;
};

using waypoint_list = fixed_vec<place_id, max_waypoints>;
using place_bitset = bitset<max_places>;

/// 路径代价，比较时先看经过图书馆次数，次数相同再看权重。
/// `UINT32_MAX` 表示不可达，因此 `<` 天然满足有限代价小于不可达。
struct route_cost {
  uint32_t library_visits;
  route_weight weight;

  static constexpr route_cost zero() noexcept { return {0u, {0u}}; }
  static constexpr route_cost unreachable() noexcept { return {UINT32_MAX, {UINT32_MAX}}; }

  constexpr bool is_unreachable() const noexcept { return library_visits == UINT32_MAX; }

  constexpr bool operator<(route_cost other) const noexcept {
    if (library_visits != other.library_visits) {
      return library_visits < other.library_visits;
    }
    return weight < other.weight;
  }

  constexpr route_cost operator+(route_cost other) const noexcept {
    if (is_unreachable() || other.is_unreachable()) {
      return unreachable();
    }
    return {library_visits + other.library_visits, weight + other.weight};
  }
};

struct edge_metrics {
  seconds travel_time;
  route_cost cost;
};

} // namespace nav

#endif
