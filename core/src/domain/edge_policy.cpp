#include "nav/algo.hpp"
#include "nav/graph.hpp"

namespace nav {
namespace {

inline constexpr uint32_t walk_speed_cm_s = 125u;
inline constexpr uint32_t bike_speed_cm_s = 420u;
inline constexpr uint32_t library_walk_bonus_cap = 2500u;

constexpr uint32_t ceil_div(uint32_t dividend, uint32_t divisor) noexcept {
  return dividend / divisor + static_cast<uint32_t>(dividend % divisor != 0u);
}

/// 按步行/骑行速度向上取整算耗时，再加上路段固定延时。
///
/// # Arguments
/// - `distance`: 道路长度（厘米）。
/// - `delay`: 路段固定延时（秒）。
/// - `mode`: 出行方式。
///
/// # Returns
/// 这条路的总耗时（秒）。
seconds compute_travel_time(centimeters distance, seconds delay, travel_mode mode) noexcept {
  const uint32_t speed = (mode == travel_mode::bike) ? bike_speed_cm_s : walk_speed_cm_s;
  return {ceil_div(distance.value, speed) + delay.value};
}

/// 计算一条有向边的寻路权重。
///
/// # Arguments
/// - `road`: 道路数据。
/// - `target`: 边终点 id。
/// - `library_id`: 图书馆 id（如果有）。
/// - `policy`: 路由策略。
///
/// # Returns
/// 寻路权重（越小越优先）。
route_weight compute_edge_weight(const road_info &road, place_id target, option<place_id> library_id,
                                 routing_policy policy) noexcept {
  uint32_t weight = road.distance.value;
  // 无台阶模式下小路加 20% 权重，尽量走大路。
  if (policy.preference == route_preference::accessible_smooth && road.kind == road_class::minor_path) {
    weight += weight / 5u;
  }
  // 步行进入图书馆最多减 25 m（2500），并且减幅不超过这段路权重的一半。
  // 如果不限制一半，短于 25 m 的路会减成 0 甚至下溢，不同长度的短路也会失去区分度。
  if (policy.mode == travel_mode::walk && library_id.contains(target)) {
    weight -= min(weight / 2u, library_walk_bonus_cap);
  }
  return {weight};
}

} // namespace

/// 判断一条有向边能不能走。能走就算出耗时和代价，不能走返回 `none`。
///
/// # Arguments
/// - `road`: 道路数据。
/// - `edge`: 有向边（起点 -> 终点）。
/// - `library_id`: 图书馆 id（如果有）。
/// - `policy`: 路由策略。
/// - `blocked`: 临时封路位图（`blocked[u]` 第 `v` 位为 1 表示 `u -> v` 不通）。
///
/// # Returns
/// 不能走返回 `none()`，能走返回耗时与代价。
option<edge_metrics> evaluate_edge(const road_info &road, directed_edge edge, option<place_id> library_id,
                                   routing_policy policy, const place_bitset (&blocked)[max_places]) noexcept {
  const bool forbidden_for_bike = (policy.mode == travel_mode::bike) &&
                                  (road.kind != road_class::main_avenue || road.surface == road_surface::stairs);
  const bool forbidden_for_accessible =
      (policy.preference == route_preference::accessible_smooth) && (road.surface == road_surface::stairs);

  if (blocked[edge.from.value].test(edge.to.value) || forbidden_for_bike || forbidden_for_accessible) {
    return option<edge_metrics>::none();
  }

  // 骑行需要尽量避开图书馆，但不能直接禁行（否则目的地是图书馆或封路时就无路可走）。
  // 这里只记录经过次数。比较路径代价时会先比次数再比权重，只要有绕行路线就会优先绕开。
  const uint32_t library_visit =
      static_cast<uint32_t>(policy.mode == travel_mode::bike && library_id.contains(edge.to));
  return option<edge_metrics>::make_some({compute_travel_time(road.distance, road.fixed_delay, policy.mode),
                                          {library_visit, compute_edge_weight(road, edge.to, library_id, policy)}});
}

} // namespace nav
