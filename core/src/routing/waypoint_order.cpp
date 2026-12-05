#include "nav/waypoint_order.hpp"

#include "nav/algo.hpp"

namespace nav {
namespace {

/// 计算按某个顺序走完所有途经点再到终点的总代价。
///
/// # Arguments
/// - `key_trees`: 起点和各途经点的最短路树。
/// - `waypoints`: 原始途经点列表。
/// - `permutation`: 当前枚举的下标顺序。
/// - `destination`: 终点。
///
/// # Returns
/// 整条路线的总代价。
route_cost evaluate_permutation_cost(const shortest_path_tree *key_trees, const waypoint_list &waypoints,
                                     const uint32_t *permutation, place_id destination) noexcept {
  // key_trees[0] 是起点树，key_trees[1 + i] 是第 i 个途经点树，按当前顺序把每段代价加起来。
  route_cost total = route_cost::zero();
  uint32_t tree_slot = 0u;

  for (uint32_t i = 0u; i < waypoints.count; ++i) {
    const uint32_t wp_slot = permutation[i];
    total = total + key_trees[tree_slot].cost_to[waypoints[wp_slot].value];
    tree_slot = wp_slot + 1u;
  }
  return total + key_trees[tree_slot].cost_to[destination.value];
}

} // namespace

/// 枚举所有途经点顺序（最多 `5! = 120` 种），挑总代价最小的那个（同代价保留先出现的）。
///
/// # Arguments
/// - `key_trees`: `[0]` 为起点树，`[1 + i]` 为第 `i` 个途经点树。
/// - `waypoints`: 原始途经点列表。
/// - `destination`: 终点。
///
/// # Returns
/// 可达返回排好序的途经点及对应树槽位，所有顺序都不通返回 `none()`。
option<ordered_waypoints> optimize_waypoint_order(const shortest_path_tree *key_trees, const waypoint_list &waypoints,
                                                  place_id destination) noexcept {
  if (waypoints.count == 0u) {
    return option<ordered_waypoints>::make_some({});
  }

  uint32_t perm[max_waypoints]{};
  uint32_t best_perm[max_waypoints]{};
  for (uint32_t i = 0u; i < waypoints.count; ++i) {
    perm[i] = i;
  }

  route_cost best_cost = route_cost::unreachable();
  do {
    const route_cost candidate = evaluate_permutation_cost(key_trees, waypoints, perm, destination);
    if (candidate < best_cost) {
      best_cost = candidate;
      copy(perm, perm + waypoints.count, best_perm);
    }
  } while (next_permutation(perm, perm + waypoints.count));

  if (best_cost.is_unreachable()) {
    return option<ordered_waypoints>::none();
  }
  return option<ordered_waypoints>::make_some(ordered_waypoints::from_order(waypoints, best_perm));
}

} // namespace nav
