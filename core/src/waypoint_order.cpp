#include "waypoint_order.hpp"

#include <algorithm>
#include <memory>

namespace nav
{
namespace
{

/// 冒泡排序，把 `[0, count)` 排成升序作为字典序全排列起点。
void bubble_sort(place_id *arr, uint32_t count) noexcept
{
    for (uint32_t end = count; end > 1u; --end)
    {
        bool swapped = false;
        for (uint32_t i = 0u; i + 1u < end; ++i)
        {
            if (arr[i] > arr[i + 1u])
            {
                std::swap(arr[i], arr[i + 1u]);
                swapped = true;
            }
        }
        if (!swapped)
        {
            break;
        }
    }
}

/// 把 `[0, count)` 原地推进到下一个字典序排列（手写全排列推进）。
bool next_permutation(place_id *arr, uint32_t count) noexcept
{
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
    std::swap(arr[pivot], arr[successor]);
    std::reverse(arr + pivot + 1u, arr + count);
    return true;
}

/// 累加 `stops[0..count)` 整条停靠链的总代价。
route_cost evaluate_route_cost(const place_id *stops, uint32_t count, const shortest_path_tree *trees) noexcept
{
    route_cost total = route_cost::zero();
    for (uint32_t i = 0u; i + 1u < count; ++i)
    {
        total = total + trees[stops[i]].cost_to[stops[i + 1u]];
    }
    return total;
}

} // namespace

void optimize_stop_order(place_id *stops, uint32_t count, const shortest_path_tree *trees) noexcept
{
    const uint32_t wp_count = count - 2u;
    auto cur = std::make_unique<place_id[]>(count);
    std::copy_n(stops, count, cur.get());
    bubble_sort(cur.get() + 1u, wp_count);

    // 先以原顺序作为基线（同代价时保留输入顺序），固定首尾，只枚举中间途经点全排列。
    route_cost best_cost = evaluate_route_cost(stops, count, trees);
    do
    {
        const route_cost candidate = evaluate_route_cost(cur.get(), count, trees);
        if (candidate < best_cost)
        {
            best_cost = candidate;
            std::copy_n(cur.get() + 1u, wp_count, stops + 1u);
        }
    } while (next_permutation(cur.get() + 1u, wp_count));
}

} // namespace nav
