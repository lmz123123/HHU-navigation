#ifndef nav_planner_hpp
#define nav_planner_hpp

#include "types.hpp"

namespace nav
{

struct plan_request
{
    uint32_t place_count;
    const road_edge *edges;
    uint32_t edge_count;
    place_id start;
    place_id end;
    bool is_bike;
    bool prefer_smooth;
    bool optimize_order;
    const place_id *waypoints;
    uint32_t waypoint_count;
};

struct route_result
{
    bool reachable;
    uint32_t lib_visits;
    route_weight weight;
    place_id *ordered_waypoints;
    uint32_t waypoint_count;
    route_segment *segments;
    uint32_t segment_count;
};

} // namespace nav

extern "C"
{

    nav::route_result nav_plan_route(const nav::plan_request *req) noexcept;

    void nav_free_route(nav::route_result *route) noexcept;

} // extern "C"

#endif
