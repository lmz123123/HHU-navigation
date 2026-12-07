#include "nav/waypoint_order.hpp"

#include "nav/algo.hpp"

namespace nav {
namespace {

route_cost evaluate_permutation_cost(const shortest_path_tree *key_trees, const waypoint_list &waypoints,
                                     const uint32_t *permutation, place_id destination) noexcept {

  route_cost total = route_cost::zero();
  uint32_t tree_slot = 0u;

  for (uint32_t i = 0u; i < waypoints.count; ++i) {
    const uint32_t wp_slot = permutation[i];
    total = total + key_trees[tree_slot].cost_to[waypoints[wp_slot].value];
    tree_slot = wp_slot + 1u;
  }
  return total + key_trees[tree_slot].cost_to[destination.value];
}

}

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

}
