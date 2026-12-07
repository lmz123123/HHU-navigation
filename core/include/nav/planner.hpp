#ifndef nav_planner_hpp
#define nav_planner_hpp

#include "nav/campus_catalog.hpp"

namespace nav {

struct plan_request {
  place_id start;
  place_id end;
  routing_policy policy;
  waypoint_order order;
  waypoint_list waypoints;
  place_bitset blocked[max_places];
};

struct planned_route {
  route_totals totals;
  waypoint_list ordered_waypoints;
  fixed_vec<route_segment, max_route_segments> segments;
};

enum class plan_failure : uint32_t {
  unreachable = 0u,
  invalid_input = 1u,
  too_many_waypoints = 2u,
  duplicate_waypoint = 3u,
  waypoint_matches_endpoint = 4u
};

using plan_outcome = expected<planned_route, plan_failure>;

plan_outcome plan_route(const campus_catalog &catalog, const plan_request &request) noexcept;

}

#endif
