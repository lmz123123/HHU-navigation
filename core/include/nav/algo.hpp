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

template <typename t> constexpr bool next_permutation(t *first, t *last) noexcept {
  if (last - first < 2)
    return false;

  t *pivot = last - 2;
  while (*pivot >= *(pivot + 1)) {
    if (pivot == first)
      return false;
    --pivot;
  }

  t *successor = last - 1;
  while (*successor <= *pivot) {
    --successor;
  }
  swap(*pivot, *successor);
  reverse(pivot + 1, last);
  return true;
}

}

#endif
