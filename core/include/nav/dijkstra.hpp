#ifndef nav_dijkstra_hpp
#define nav_dijkstra_hpp

#include "nav/graph.hpp"

namespace nav
{

/// 单源最短路径树：按顶点编号存放最小代价和前驱路段。
struct shortest_path_tree
{
    uint32_t place_count = 0u;
    place_id origin = 0u;
    route_cost *cost_to = nullptr;
    route_segment *incoming = nullptr;
};

void dijkstra_solve(const graph *network, place_id origin, shortest_path_tree *out) noexcept;
void spt_free(shortest_path_tree *tree) noexcept;

} // namespace nav

#endif
