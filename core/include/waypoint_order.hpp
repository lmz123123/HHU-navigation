#ifndef nav_waypoint_order_hpp
#define nav_waypoint_order_hpp

#include "dijkstra.hpp"

namespace nav
{

/// 固定首尾停靠点，枚举中间途经点的全排列，原地调整 `stops[0..count)` 为总代价最小的顺序。
/// 要求 `count >= 4`，`trees` 按 `place_id` 索引且已对 `stops[0..count - 1)` 求解完毕。
void optimize_stop_order(place_id *stops, uint32_t count, const shortest_path_tree *trees) noexcept;

} // namespace nav

#endif
