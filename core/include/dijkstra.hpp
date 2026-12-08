#ifndef nav_dijkstra_hpp
#define nav_dijkstra_hpp

#include "graph.hpp"

#include <memory>

namespace nav
{

/// 单源最短路径树：按顶点编号存放最小代价和前驱有向边指针。
struct shortest_path_tree
{
    place_id origin = 0u;
    std::unique_ptr<route_cost[]> cost_to{};
    std::unique_ptr<const road_edge *[]> incoming{};
};

shortest_path_tree dijkstra_solve(const graph &network, place_id origin) noexcept;

} // namespace nav

#endif
