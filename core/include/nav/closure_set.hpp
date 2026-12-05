#ifndef nav_closure_set_hpp
#define nav_closure_set_hpp

#include "nav/types.hpp"

namespace nav {

/// `blocked_targets_from[u]` 的第 `v` 位为 1 表示 `u -> v` 不通。
struct closure_set {
  uint32_t blocked_targets_from[max_places];

  static constexpr closure_set empty() noexcept { return {}; }

  constexpr void block(directed_edge edge) noexcept { blocked_targets_from[edge.from.value] |= (1u << edge.to.value); }

  constexpr bool is_blocked(directed_edge edge) const noexcept {
    return (blocked_targets_from[edge.from.value] & (1u << edge.to.value)) != 0u;
  }
};

} // namespace nav

#endif
