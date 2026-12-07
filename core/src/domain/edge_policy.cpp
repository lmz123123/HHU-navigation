#include "nav/graph.hpp"

namespace nav
{
namespace
{

inline constexpr uint32_t walk_speed_cm_s = 125u;
inline constexpr uint32_t bike_speed_cm_s = 420u;
inline constexpr uint32_t library_walk_bonus_cap = 2500u;

constexpr uint32_t ceil_div(uint32_t dividend, uint32_t divisor) noexcept
{
    return dividend / divisor + static_cast<uint32_t>(dividend % divisor != 0u);
}

bool is_blocked(const list<directed_edge> &closures, directed_edge edge) noexcept
{
    for (const auto *cur = closures.head.next; cur != nullptr; cur = cur->next)
    {
        if (cur->value == edge)
        {
            return true;
        }
    }
    return false;
}

/// 按步行/骑行速度向上取整算耗时，再加上路段固定延时。
seconds compute_travel_time(centimeters distance, seconds delay, bool is_bike) noexcept
{
    const uint32_t speed = is_bike ? bike_speed_cm_s : walk_speed_cm_s;
    return ceil_div(distance, speed) + delay;
}

/// 计算一条有向边的寻路权重（越小越优先）。
route_weight compute_edge_weight(const road_info &road, directed_edge edge, const uint8_t *library_nodes,
                                 routing_policy policy) noexcept
{
    uint32_t weight = road.distance;
    // 无台阶模式下小路加 20% 权重，尽量走大路。
    if (policy.prefer_smooth && !road.is_main_avenue)
    {
        weight += weight / 5u;
    }
    // 步行从馆外进入图书馆集合时，最多减 25 m（2500），且减幅不超过半段权重。
    // 仅对入馆边生效，避免在多入口图书馆环路内叠加减权。
    const bool entering_library = library_nodes[edge.from] == 0u && library_nodes[edge.to] != 0u;
    if (!policy.is_bike && entering_library)
    {
        const uint32_t half = weight / 2u;
        weight -= (half < library_walk_bonus_cap) ? half : library_walk_bonus_cap;
    }
    return weight;
}

} // namespace

/// 判断一条有向边能不能走。能走就算出耗时和代价，不能走返回 `cost = route_cost::unreachable()`。
edge_metrics evaluate_edge(const road_info &road, directed_edge edge, const uint8_t *library_nodes,
                           routing_policy policy, const list<directed_edge> &closures) noexcept
{
    const bool forbidden_for_bike = policy.is_bike && (!road.is_main_avenue || road.has_stairs);
    const bool forbidden_for_accessible = policy.prefer_smooth && road.has_stairs;

    if (is_blocked(closures, edge) || forbidden_for_bike || forbidden_for_accessible)
    {
        return {0u, route_cost::unreachable()};
    }

    // 骑行需要尽量避开图书馆，但不能直接禁行（否则目的地是图书馆或封路时就无路可走）。
    // 这里只记录经过次数。比较路径代价时会先比次数再比权重，只要有绕行路线就会优先绕开。
    const uint32_t library_visit = static_cast<uint32_t>(policy.is_bike && library_nodes[edge.to] != 0u);
    return edge_metrics{compute_travel_time(road.distance, road.fixed_delay, policy.is_bike),
                        {library_visit, compute_edge_weight(road, edge, library_nodes, policy)}};
}

} // namespace nav
