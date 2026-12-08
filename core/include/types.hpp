#ifndef nav_types_hpp
#define nav_types_hpp

#include <compare>
#include <stdint.h>

namespace nav
{

using place_id = uint32_t;
using road_id = uint32_t;
using centimeters = uint32_t;
using route_weight = uint32_t;

struct road_edge
{
    place_id from;
    place_id to;
    road_id road;
    centimeters distance;
    bool is_main;
    bool has_stairs;
    bool from_library;
    bool to_library;
};

struct route_segment
{
    place_id from;
    place_id to;
    road_id road;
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

    constexpr auto operator<=>(const route_cost &) const noexcept = default;

    constexpr route_cost operator+(route_cost other) const noexcept
    {
        if (is_unreachable() || other.is_unreachable())
        {
            return unreachable();
        }
        return {library_visits + other.library_visits, weight + other.weight};
    }
};

} // namespace nav

#endif
