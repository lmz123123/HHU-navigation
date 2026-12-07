#ifndef nav_planner_hpp
#define nav_planner_hpp

#include "nav/campus_catalog.hpp"
#include "nav/waypoint_order.hpp"

namespace nav
{

/// 路线规划请求。`waypoints` 与 `closures` 直接使用单向链表，析构时自动释放。
struct plan_request
{
    place_id start = 0u;
    place_id end = 0u;
    routing_policy policy{};
    bool optimize_order = false;
    list<place_id> waypoints{};
    list<directed_edge> closures{};

    plan_request() noexcept = default;

    ~plan_request() noexcept
    {
        reset();
    }

    plan_request(const plan_request &) = delete;
    plan_request &operator=(const plan_request &) = delete;

    void reset() noexcept
    {
        list_free(&waypoints);
        list_free(&closures);
    }
};

struct planned_route
{
    route_totals totals{};
    ordered_waypoints waypoints{};
    list<route_segment> segments{};

    planned_route() noexcept = default;

    ~planned_route() noexcept
    {
        reset();
    }

    planned_route(const planned_route &) = delete;
    planned_route &operator=(const planned_route &) = delete;

    void reset() noexcept
    {
        totals = {};
        waypoints = {};
        list_free(&segments);
    }
};

enum class plan_outcome : uint32_t
{
    ok = 0u,
    unreachable = 1u,
    invalid_input = 2u,
    too_many_waypoints = 3u,
    duplicate_waypoint = 4u,
    waypoint_matches_endpoint = 5u
};

plan_outcome plan_route(const campus_catalog &catalog, const plan_request &request, planned_route &out) noexcept;

} // namespace nav

#endif
