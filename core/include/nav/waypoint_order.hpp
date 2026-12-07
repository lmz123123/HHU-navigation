#ifndef nav_waypoint_order_hpp
#define nav_waypoint_order_hpp

#include "nav/dijkstra.hpp"

#include <optional>

namespace nav
{

struct ordered_waypoints
{
    waypoint_list places;
    uint32_t tree_slots[max_waypoints];

    static constexpr ordered_waypoints in_input_order(const waypoint_list &waypoints) noexcept
    {
        ordered_waypoints res{};
        res.places = waypoints;
        for (uint32_t i = 0u; i < waypoints.count; ++i)
        {
            res.tree_slots[i] = i + 1u;
        }
        return res;
    }

    static constexpr ordered_waypoints from_order(const waypoint_list &waypoints, const uint32_t *order) noexcept
    {
        ordered_waypoints res{};
        for (uint32_t i = 0u; i < waypoints.count; ++i)
        {
            res.places.push(waypoints[order[i]]);
            res.tree_slots[i] = order[i] + 1u;
        }
        return res;
    }
};

std::optional<ordered_waypoints> optimize_waypoint_order(const shortest_path_tree *key_trees,
                                                         const waypoint_list &waypoints, place_id destination) noexcept;

} // namespace nav

#endif
