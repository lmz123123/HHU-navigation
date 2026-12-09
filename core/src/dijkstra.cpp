#include "dijkstra.hpp"

#include <memory>

namespace nav
{
namespace
{

// 从尚未确认最小代价的地点中，找出当前代价最小的一个。
place_id find_closest_place(uint32_t place_count, const bool confirmed[], const shortest_path_tree &tree) noexcept
{
    place_id closest = place_count; // 用超出编号范围的 place_count 表示没找到
    route_cost min_cost = route_cost::unreachable();
    for (place_id id = 0u; id < place_count; ++id)
    {
        const route_cost cost = tree.cost_to[id];
        if (!confirmed[id] && !cost.is_unreachable() && cost < min_cost)
        {
            closest = id;
            min_cost = cost;
        }
    }
    return closest;
}

// 逐条检查从 current 出发的道路，看经过 current 能否以更小的代价到达邻居。
void update_neighbor_costs(const graph &network, place_id current, shortest_path_tree &tree) noexcept
{
    for (const graph_arc &arc : network.outgoing[current])
    {
        const place_id neighbor = arc.edge->to;
        const route_cost new_cost = tree.cost_to[current] + arc.cost;
        if (new_cost < tree.cost_to[neighbor])
        {
            tree.cost_to[neighbor] = new_cost;
            tree.incoming[neighbor] = arc.edge; // 记下到达邻居的最后一条边，方便回溯路线
        }
    }
}

} // namespace

shortest_path_tree dijkstra_solve(const graph &network, place_id origin) noexcept
{
    const uint32_t place_count = network.place_count;
    shortest_path_tree tree;
    tree.origin = origin;
    tree.cost_to = std::make_unique<route_cost[]>(place_count);
    tree.incoming = std::make_unique<const road_edge *[]>(place_count);
    auto confirmed = std::make_unique<bool[]>(place_count); // 初始全为 false

    // cost_to[id] 记录目前找到的从起点到 id 的最小代价。
    for (place_id id = 0u; id < place_count; ++id)
    {
        tree.cost_to[id] = route_cost::unreachable();
    }
    tree.cost_to[origin] = route_cost::zero();

    while (true)
    {
        const place_id current = find_closest_place(place_count, confirmed.get(), tree);
        if (current == place_count)
        {
            break;
        }
        confirmed[current] = true;
        update_neighbor_costs(network, current, tree);
    }
    return tree;
}

} // namespace nav
