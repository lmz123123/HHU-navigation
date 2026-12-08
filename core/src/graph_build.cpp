#include "graph.hpp"

namespace nav
{

/// 按当前出行方式建邻接表图，只保留能通行的有向边。
graph build_graph(uint32_t place_count, std::span<const road_edge> edges, routing_policy policy) noexcept
{
    graph network{place_count, std::make_unique<list<graph_arc>[]>(place_count)};
    for (const road_edge &edge : edges)
    {
        const route_cost cost = evaluate_edge_cost(edge, policy);
        if (!cost.is_unreachable())
        {
            network.outgoing[edge.from].push_front({&edge, cost});
        }
    }
    return network;
}

} // namespace nav
