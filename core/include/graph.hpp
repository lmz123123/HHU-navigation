#ifndef nav_graph_hpp
#define nav_graph_hpp

#include "list.hpp"
#include "types.hpp"

#include <memory>
#include <span>

namespace nav
{

struct routing_policy
{
    bool is_bike = false;
    bool prefer_smooth = false;
};

/// 图里的有向边：直接引用输入 `road_edge` 并附带当前策略下的代价。
struct graph_arc
{
    const road_edge *edge;
    route_cost cost;
};

/// 邻接表图：`outgoing[u]` 是顶点 `u` 的出边单向链表。
struct graph
{
    uint32_t place_count = 0u;
    std::unique_ptr<list<graph_arc>[]> outgoing{};
};

/// 评估一条有向边在当前策略下的代价；禁行返回 `route_cost::unreachable()`。
route_cost evaluate_edge_cost(const road_edge &edge, routing_policy policy) noexcept;

graph build_graph(uint32_t place_count, std::span<const road_edge> edges, routing_policy policy) noexcept;

} // namespace nav

#endif
