#ifndef nav_algo_hpp
#define nav_algo_hpp

namespace nav {

template <typename t> constexpr t min(t left, t right) noexcept { return left < right ? left : right; }

template <typename t> constexpr void swap(t &left, t &right) noexcept {
  t tmp = left;
  left = right;
  right = tmp;
}

template <typename t> constexpr void fill(t *first, t *last, const t &value) noexcept {
  for (; first != last; ++first) {
    *first = value;
  }
}

template <typename t> constexpr void copy(const t *first, const t *last, t *dest) noexcept {
  for (; first != last; ++first, ++dest) {
    *dest = *first;
  }
}

template <typename t> constexpr void reverse(t *first, t *last) noexcept {
  while (first < last && first < --last) {
    swap(*first++, *last);
  }
}

/// 把 `[first, last)` 原地推进到下一个字典序排列（同标准库 `next_permutation`）。
///
/// # Arguments
/// - `first`: 序列起始指针。
/// - `last`: 序列尾后指针。
///
/// # Returns
/// 还有下一个排列返回 `true`，已经是最后一个返回 `false`。
template <typename t> constexpr bool next_permutation(t *first, t *last) noexcept {
  if (last - first < 2)
    return false;

  // 从右往左找第一个比右边小的位置，找不到说明已经是最后一个排列。
  t *pivot = last - 2;
  while (*pivot >= *(pivot + 1)) {
    if (pivot == first)
      return false;
    --pivot;
  }

  // 在右边找比它大的最小元素交换，再把后面的部分翻转成递增。
  t *successor = last - 1;
  while (*successor <= *pivot) {
    --successor;
  }
  swap(*pivot, *successor);
  reverse(pivot + 1, last);
  return true;
}

} // namespace nav

#endif
