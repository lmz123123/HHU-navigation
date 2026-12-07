#include "nav/waypoint_order.hpp"

namespace nav
{
namespace
{

/// 把 `[0, count)` 原地推进到下一个字典序排列（手写全排列推进）。
bool next_permutation(uint32_t *arr, uint32_t count) noexcept
{
    if (count < 2u)
    {
        return false;
    }

    // 从右往左找第一个比右边小的位置，找不到说明已经是最后一个排列。
    uint32_t pivot = count - 2u;
    while (arr[pivot] >= arr[pivot + 1u])
    {
        if (pivot == 0u)
        {
            return false;
        }
        --pivot;
    }

    // 在右边找比它大的最小元素交换，再把后面的部分翻转成递增。
    uint32_t successor = count - 1u;
    while (arr[successor] <= arr[pivot])
    {
        --successor;
    }
    uint32_t tmp = arr[pivot];
    arr[pivot] = arr[successor];
    arr[successor] = tmp;

    uint32_t left = pivot + 1u;
    uint32_t right = count - 1u;
    while (left < right)
    {
        tmp = arr[left];
        arr[left] = arr[right];
        arr[right] = tmp;
        ++left;
        --right;
    }
    return true;
}

/// 计算按某个顺序走完所有途经点再到终点的总代价。
route_cost evaluate_permutation_cost(const shortest_path_tree *key_trees, const place_id *waypoints, uint32_t count,
                                     const uint32_t *permutation, place_id destination) noexcept
{
    // key_trees[0] 是起点树，key_trees[1 + i] 是第 i 个途经点树，按当前顺序把每段代价加起来。
    route_cost total = route_cost::zero();
    uint32_t tree_slot = 0u;

    for (uint32_t i = 0u; i < count; ++i)
    {
        const uint32_t wp_slot = permutation[i];
        total = total + key_trees[tree_slot].cost_to[waypoints[wp_slot]];
        tree_slot = wp_slot + 1u;
    }
    return total + key_trees[tree_slot].cost_to[destination];
}

} // namespace

void ordered_waypoints_from_input(const list<place_id> *waypoints, ordered_waypoints *out) noexcept
{
    out->count = 0u;
    for (const auto *cur = waypoints->head.next; cur != nullptr && out->count < max_waypoints; cur = cur->next)
    {
        out->places[out->count] = cur->value;
        out->tree_slots[out->count] = out->count + 1u;
        ++out->count;
    }
}

/// 枚举所有途经点顺序（最多 `5! = 120` 种），挑总代价最小的那个（同代价保留先出现的）。
bool optimize_waypoint_order(const shortest_path_tree *key_trees, const list<place_id> *waypoints, place_id destination,
                             ordered_waypoints *out) noexcept
{
    out->count = 0u;
    if (waypoints->count == 0u)
    {
        return true;
    }

    place_id stops[max_waypoints]{};
    uint32_t perm[max_waypoints]{};
    uint32_t best_perm[max_waypoints]{};
    uint32_t count = 0u;
    for (const auto *cur = waypoints->head.next; cur != nullptr && count < max_waypoints; cur = cur->next)
    {
        stops[count] = cur->value;
        perm[count] = count;
        ++count;
    }

    route_cost best_cost = route_cost::unreachable();
    do
    {
        const route_cost candidate = evaluate_permutation_cost(key_trees, stops, count, perm, destination);
        if (candidate < best_cost)
        {
            best_cost = candidate;
            for (uint32_t i = 0u; i < count; ++i)
            {
                best_perm[i] = perm[i];
            }
        }
    } while (next_permutation(perm, count));

    if (best_cost.is_unreachable())
    {
        return false;
    }

    out->count = count;
    for (uint32_t i = 0u; i < count; ++i)
    {
        out->places[i] = stops[best_perm[i]];
        out->tree_slots[i] = best_perm[i] + 1u;
    }
    return true;
}

} // namespace nav
