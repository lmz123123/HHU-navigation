#ifndef nav_graph_hpp
#define nav_graph_hpp

#include "nav/campus_catalog.hpp"

namespace nav
{

/// 图里的有向边。建图时已经过滤掉禁行边，放进来的边都能走。
struct graph_arc
{
    route_segment segment;
    route_cost cost;
};

using arc_node = list_node<graph_arc>;

/// 指针邻接表图：`head[u]` 是顶点 `u` 的出边单向链表头指针。
struct graph
{
    uint32_t place_count = 0u;
    arc_node **head = nullptr;
};

void graph_init(graph *g, uint32_t place_count) noexcept;
void graph_add_arc(graph *g, graph_arc arc) noexcept;
void graph_free(graph *g) noexcept;

edge_metrics evaluate_edge(const road_info &road, directed_edge edge, const uint8_t *library_nodes,
                           routing_policy policy, const list<directed_edge> &closures) noexcept;

void build_graph(const campus_catalog &catalog, routing_policy policy, const list<directed_edge> &closures,
                 graph &out) noexcept;

} // namespace nav

#endif
