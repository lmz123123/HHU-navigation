#ifndef nav_types_hpp
#define nav_types_hpp

#include <stdint.h>

namespace nav
{

inline constexpr uint32_t max_waypoints = 5u;
inline constexpr uint32_t invalid_place = UINT32_MAX;

using place_id = uint32_t;
using road_id = uint32_t;
using centimeters = uint32_t;
using route_weight = uint32_t;
using seconds = uint32_t;
using minutes = uint32_t;

struct directed_edge
{
    place_id from;
    place_id to;

    constexpr directed_edge reversed() const noexcept
    {
        return {to, from};
    }

    constexpr bool operator==(directed_edge other) const noexcept
    {
        return from == other.from && to == other.to;
    }
};

struct routing_policy
{
    bool is_bike = false;
    bool prefer_smooth = false;
};

struct road_info
{
    place_id from;
    place_id to;
    centimeters distance;
    bool is_main_avenue;
    bool has_stairs;
    seconds fixed_delay;
};

struct route_segment
{
    place_id from;
    place_id to;
    road_id road;
    centimeters distance;
    seconds travel_time;
};

struct route_totals
{
    centimeters total_distance;
    seconds travel_time;
    minutes waypoint_stop_time;
};

/// 路径代价，比较时先看经过图书馆次数，次数相同再看权重。
/// `UINT32_MAX` 表示不可达，因此 `<` 天然满足有限代价小于不可达。
struct route_cost
{
    uint32_t library_visits;
    route_weight weight;

    static constexpr route_cost zero() noexcept
    {
        return {0u, 0u};
    }

    static constexpr route_cost unreachable() noexcept
    {
        return {UINT32_MAX, UINT32_MAX};
    }

    constexpr bool is_unreachable() const noexcept
    {
        return library_visits == UINT32_MAX;
    }

    constexpr bool operator<(route_cost other) const noexcept
    {
        if (library_visits != other.library_visits)
        {
            return library_visits < other.library_visits;
        }
        return weight < other.weight;
    }

    constexpr route_cost operator+(route_cost other) const noexcept
    {
        if (is_unreachable() || other.is_unreachable())
        {
            return unreachable();
        }
        return {library_visits + other.library_visits, weight + other.weight};
    }
};

struct edge_metrics
{
    seconds travel_time;
    route_cost cost;
};

} // namespace nav

#endif
