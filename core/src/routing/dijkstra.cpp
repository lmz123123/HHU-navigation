#include "nav/dijkstra.hpp"

namespace nav {

shortest_path_tree dijkstra_solve(const graph &network, place_id origin) noexcept {
  auto tree = shortest_path_tree::from_origin(origin, network.place_count);
  bool visited[max_places]{};

  auto next_in_frontier = [&]() noexcept {
    auto best = option<uint32_t>::none();
    for (uint32_t id = 0u; id < network.place_count; ++id) {
      if (visited[id] || tree.cost_to[id].is_unreachable())
        continue;
      if (!best || tree.cost_to[id] < tree.cost_to[best.value()])
        best = option<uint32_t>::make_some(id);
    }
    return best;
  };

  while (const auto next = next_in_frontier()) {
    const uint32_t u = next.value();
    visited[u] = true;
    for (const auto &arc : network.outgoing[u]) {
      const route_cost candidate = tree.cost_to[u] + arc.cost;
      const uint32_t z = arc.segment.to.value;
      if (candidate < tree.cost_to[z]) {
        tree.cost_to[z] = candidate;
        tree.incoming[z] = arc.segment;
      }
    }
  }
  return tree;
}

}
