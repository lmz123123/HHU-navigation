#ifndef nav_algebra_hpp
#define nav_algebra_hpp

#include <stddef.h>
#include <stdint.h>

namespace nav {

/// 带类型标签的 `uint32_t`，用来在编译期区分不同语义的整数。
template <typename tag> struct strong_u32 {
  uint32_t value;

  constexpr bool operator==(strong_u32 other) const noexcept { return value == other.value; }
  constexpr bool operator!=(strong_u32 other) const noexcept { return value != other.value; }
  constexpr bool operator<(strong_u32 other) const noexcept { return value < other.value; }
  constexpr strong_u32 operator+(strong_u32 other) const noexcept { return {value + other.value}; }
  constexpr strong_u32 &operator+=(strong_u32 other) noexcept {
    value += other.value;
    return *this;
  }
};

/// 可选值，无堆分配。
template <typename t> struct option {
  bool has_value;
  t val;

  static constexpr option none() noexcept { return {false, {}}; }
  static constexpr option make_some(t value) noexcept { return {true, value}; }

  constexpr bool is_some() const noexcept { return has_value; }
  constexpr bool is_none() const noexcept { return !has_value; }
  constexpr explicit operator bool() const noexcept { return has_value; }
  constexpr const t &value() const noexcept { return val; }
  constexpr bool contains(t expected_value) const noexcept { return has_value && val == expected_value; }
};

enum class expected_tag : uint32_t { ok = 0u, err = 1u };

/// 标准布局的结果类型，保存成功值或错误码，可以直接从 WASM 返回。
template <typename t, typename e> struct expected {
  expected_tag tag;
  union {
    t ok;
    e err;
  } payload;

  static constexpr expected make_ok(t value) noexcept {
    expected res{};
    res.tag = expected_tag::ok;
    res.payload.ok = value;
    return res;
  }

  static constexpr expected make_err(e error) noexcept {
    expected res{};
    res.tag = expected_tag::err;
    res.payload.err = error;
    return res;
  }

  constexpr bool is_ok() const noexcept { return tag == expected_tag::ok; }
  constexpr const t &value() const noexcept { return payload.ok; }
  constexpr e error() const noexcept { return payload.err; }
};

/// 标准布局的定容数组，不分配堆内存，可以直接跨 WASM 共享。
template <typename t, uint32_t capacity> struct fixed_vec {
  uint32_t count;
  t items[capacity];

  constexpr void push(t value) noexcept { items[count++] = value; }
  constexpr void clear() noexcept { count = 0u; }
  constexpr const t &operator[](uint32_t index) const noexcept { return items[index]; }
  constexpr t &operator[](uint32_t index) noexcept { return items[index]; }
  constexpr const t *begin() const noexcept { return items; }
  constexpr const t *end() const noexcept { return items + count; }
  constexpr t *begin() noexcept { return items; }
  constexpr t *end() noexcept { return items + count; }
};

/// 标准布局的定长位数组，按 32 位词分段，无 8 字节对齐填充。
template <uint32_t bit_count> struct bitset {
  static constexpr uint32_t word_count = (bit_count + 31u) / 32u;

  uint32_t words[word_count];

  constexpr void set(uint32_t index) noexcept { words[index >> 5u] |= (1u << (index & 31u)); }
  constexpr bool test(uint32_t index) const noexcept { return (words[index >> 5u] & (1u << (index & 31u))) != 0u; }
};

} // namespace nav

#endif
