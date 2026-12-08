#include "dijkstra.hpp"

#include <algorithm>
#include <memory>
#include <ranges>

/*
 * Dijkstra
 *
 * 从起点 origin 出发，我们要算出它到所有可达点的最小代价。
 * 一个想法：一次确定一个点，把已经算出最小代价的点放进集合 visited，
 * 把能从 visited 一步到达的未访问点记作 frontier，每个点维护 cost_to（只经过 visited 再一步跨过去的最小代价）。
 *
 * 一开始 visited 是空的，最先能定下来的是 origin（边权非负，绕一圈回来不会更小，所以代价为 0）。
 * 把 origin 放进 visited 后，用它的出边初始化 frontier 的 cost_to。
 *
 * 假设 visited 里的点都已经拿到最小代价，且 frontier 里的每个点都维护着正确的 cost_to。
 * 任何离开 visited 的路径，第一步跨出来时必先落到 frontier 里的某一点，到此为止的代价至少是它的 cost_to。
 * 之后继续走，因为边权非负，总代价只会更大或不变。
 * 所以直接从 frontier 里挑 cost_to 最小的 u，就不可能有更短的路径绕到 u，u 可以直接放进 visited。
 *
 * 把 u 放进 visited 后，对新的 frontier 里的点 z，新多出来的“只经过 visited 再一步到 z”的路径最后一步一定是 u -> z。
 * 因为 u 已经拿到最小代价且加法保序，这类路径的最小代价就是 cost_to[u] + w(u, z)，
 * 拿它和原来的 cost_to[z] 取较小值，就维持了 frontier 上 cost_to 的不变式。
 *
 * 重复“挑 frontier 里最小的 u 放进 visited，再用它的出边更新邻居”直到 frontier 为空，就是完整的 Dijkstra。
 *
 * 这里的代价是二元组 route_cost(library_visits, weight)，两项都非负且相加保序，上述推导直接成立。
 */

namespace nav
{

shortest_path_tree dijkstra_solve(const graph &network, place_id origin) noexcept
{
    namespace rng = std::ranges;
    namespace vw = std::views;

    const uint32_t n = network.place_count;
    shortest_path_tree tree{origin, std::make_unique<route_cost[]>(n), std::make_unique<const road_edge *[]>(n)};
    auto visited = std::make_unique<bool[]>(n);

    rng::fill_n(tree.cost_to.get(), n, route_cost::unreachable());
    tree.cost_to[origin] = route_cost::zero();

    for (;;)
    {
        // 从 frontier（未访问且已可达节点）中挑出最小代价的节点 u。
        auto frontier = vw::iota(0u, n) |
                        vw::filter([&](place_id id) { return !visited[id] && !tree.cost_to[id].is_unreachable(); });
        const auto it = rng::min_element(frontier, {}, [&](place_id id) { return tree.cost_to[id]; });
        if (it == rng::end(frontier))
        {
            break;
        }

        const place_id u = *it;
        visited[u] = true;
        auto relaxed =
            network.outgoing[u] |
            vw::transform([&](const graph_arc &arc) { return graph_arc{arc.edge, tree.cost_to[u] + arc.cost}; }) |
            vw::filter([&](const graph_arc &cand) { return cand.cost < tree.cost_to[cand.edge->to]; });
        for (const auto &[edge, cost] : relaxed)
        {
            tree.cost_to[edge->to] = cost;
            tree.incoming[edge->to] = edge;
        }
    }
    return tree;
}

} // namespace nav
