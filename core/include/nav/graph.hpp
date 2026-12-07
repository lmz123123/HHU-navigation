#ifndef nav_graph_hpp
#define nav_graph_hpp

#include "nav/campus_catalog.hpp"

#include <optional>

namespace nav
{

/// 图里的有向边。建图时已经过滤掉禁行边，放进来的边都能走。
struct graph_arc
{
    route_segment segment;
    route_cost cost;
};

struct graph
{
    uint32_t place_count;
    fixed_vec<graph_arc, max_place_degree> outgoing[max_places];
};

std::optional<edge_metrics> evaluate_edge(const road_info &road, directed_edge edge, const place_bitset &library_nodes,
                                          routing_policy policy, const place_bitset (&blocked)[max_places]) noexcept;

graph build_graph(const campus_catalog &catalog, routing_policy policy,
                  const place_bitset (&blocked)[max_places]) noexcept;

} // namespace nav

#endif
