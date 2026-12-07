#ifndef nav_dijkstra_hpp
#define nav_dijkstra_hpp

#include "nav/graph.hpp"

#include <algorithm>

namespace nav
{

struct shortest_path_tree
{
    place_id origin;
    route_cost cost_to[max_places];
    route_segment incoming[max_places];

    static constexpr shortest_path_tree from_origin(place_id origin, uint32_t place_count) noexcept
    {
        shortest_path_tree tree{};
        tree.origin = origin;
        std::fill(tree.cost_to, tree.cost_to + place_count, route_cost::unreachable());
        tree.cost_to[origin] = route_cost::zero();
        return tree;
    }
};

shortest_path_tree dijkstra_solve(const graph &network, place_id origin) noexcept;

} // namespace nav

#endif
