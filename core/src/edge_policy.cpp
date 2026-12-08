#include "graph.hpp"

#include <algorithm>

namespace nav
{
namespace
{

inline constexpr uint32_t library_walk_bonus_cap = 2500u;

/// 计算一条有向边的寻路权重（越小越优先）。
route_weight compute_edge_weight(const road_edge &edge, routing_policy policy) noexcept
{
    uint32_t weight = edge.distance;
    // 无台阶模式下小路加 20% 权重，尽量走大路。
    if (policy.prefer_smooth && !edge.is_main)
    {
        weight += weight / 5u;
    }
    // 步行从馆外进入图书馆集合时，最多减 25 m（2500），且减幅不超过半段权重。
    // 仅对入馆边生效，避免在多入口图书馆环路内叠加减权。
    if (!policy.is_bike && !edge.from_library && edge.to_library)
    {
        weight -= std::min(weight / 2u, library_walk_bonus_cap);
    }
    return weight;
}

} // namespace

route_cost evaluate_edge_cost(const road_edge &edge, routing_policy policy) noexcept
{
    const bool forbidden_for_bike = policy.is_bike && (!edge.is_main || edge.has_stairs);
    const bool forbidden_for_accessible = policy.prefer_smooth && edge.has_stairs;
    if (forbidden_for_bike || forbidden_for_accessible)
    {
        return route_cost::unreachable();
    }

    // 骑行需要尽量避开图书馆，但不能直接禁行（否则目的地是图书馆或封路时就无路可走）。
    // 这里只记录经过次数。比较路径代价时会先比次数再比权重，只要有绕行路线就会优先绕开。
    const uint32_t library_visit = static_cast<uint32_t>(policy.is_bike && edge.to_library);
    return {library_visit, compute_edge_weight(edge, policy)};
}

} // namespace nav
