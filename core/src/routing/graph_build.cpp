#include "nav/graph.hpp"

namespace nav {
namespace {

void append_if_passable(graph &network, road_id id, const road_info &road, directed_edge edge,
                        option<place_id> library_id, routing_policy policy,
                        const place_bitset (&blocked)[max_places]) noexcept {
  const auto passability = evaluate_edge(road, edge, library_id, policy, blocked);
  if (passability.is_none())
    return;

  const auto &metrics = passability.value();
  network.outgoing[edge.from.value].push({{edge.from, edge.to, id, road.distance, metrics.travel_time}, metrics.cost});
}

} // namespace

/// 按当前出行方式和封路情况建图，只保留能通行的有向边。
///
/// # Arguments
/// - `catalog`: 校园地图数据。
/// - `policy`: 路由策略。
/// - `blocked`: 临时封路位图。
///
/// # Returns
/// 建好的可通行图。
graph build_graph(const campus_catalog &catalog, routing_policy policy,
                  const place_bitset (&blocked)[max_places]) noexcept {
  graph network{};
  network.place_count = catalog.place_stops.count;
  for (uint32_t raw_road = 0u; raw_road < catalog.roads.count; ++raw_road) {
    const road_id id = {raw_road};
    const road_info &road = catalog.roads[raw_road];
    const directed_edge forward = {road.from, road.to};

    // 一条无向路拆成正反两条有向边，单向封路时两边分别判断。
    append_if_passable(network, id, road, forward, catalog.library_id, policy, blocked);
    append_if_passable(network, id, road, forward.reversed(), catalog.library_id, policy, blocked);
  }
  return network;
}

} // namespace nav
