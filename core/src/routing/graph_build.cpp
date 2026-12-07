#include "nav/graph.hpp"

namespace nav
{
namespace
{

void append_if_passable(graph &network, road_id id, const road_info &road, directed_edge edge,
                        const uint8_t *library_nodes, routing_policy policy,
                        const list<directed_edge> &closures) noexcept
{
    const edge_metrics metrics = evaluate_edge(road, edge, library_nodes, policy, closures);
    if (metrics.cost.is_unreachable())
    {
        return;
    }

    graph_add_arc(&network, {{edge.from, edge.to, id, road.distance, metrics.travel_time}, metrics.cost});
}

} // namespace

/// 按当前出行方式和封路情况建邻接表图，只保留能通行的有向边。
void build_graph(const campus_catalog &catalog, routing_policy policy, const list<directed_edge> &closures,
                 graph &out) noexcept
{
    graph_init(&out, catalog.place_count);
    road_id id = 0u;
    for (const auto *cur = catalog.roads.head.next; cur != nullptr; cur = cur->next, ++id)
    {
        const road_info &road = cur->value;
        const directed_edge forward = {road.from, road.to};

        // 一条无向路拆成正反两条有向边，单向封路时两边分别判断。
        append_if_passable(out, id, road, forward, catalog.library_nodes, policy, closures);
        append_if_passable(out, id, road, forward.reversed(), catalog.library_nodes, policy, closures);
    }
}

} // namespace nav
