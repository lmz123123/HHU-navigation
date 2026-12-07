#ifndef nav_waypoint_order_hpp
#define nav_waypoint_order_hpp

#include "nav/dijkstra.hpp"

namespace nav
{

/// 排序后的途经点及其对应的最短路树槽位（最多 `max_waypoints` 个）。
struct ordered_waypoints
{
    uint32_t count = 0u;
    place_id places[max_waypoints]{};
    uint32_t tree_slots[max_waypoints]{};
};

void ordered_waypoints_from_input(const list<place_id> *waypoints, ordered_waypoints *out) noexcept;
bool optimize_waypoint_order(const shortest_path_tree *key_trees, const list<place_id> *waypoints, place_id destination,
                             ordered_waypoints *out) noexcept;

} // namespace nav

#endif
