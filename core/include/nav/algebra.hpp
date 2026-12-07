#ifndef nav_algebra_hpp
#define nav_algebra_hpp

#include <cstddef>
#include <cstdint>

namespace nav
{

/// 标准布局的定容数组，不分配堆内存，可以直接跨 WASM 共享。
template <typename t, uint32_t capacity> struct fixed_vec
{
    uint32_t count;
    t items[capacity];

    constexpr void push(t value) noexcept
    {
        items[count++] = value;
    }
    constexpr void clear() noexcept
    {
        count = 0u;
    }
    constexpr const t &operator[](uint32_t index) const noexcept
    {
        return items[index];
    }
    constexpr t &operator[](uint32_t index) noexcept
    {
        return items[index];
    }
    constexpr const t *begin() const noexcept
    {
        return items;
    }
    constexpr const t *end() const noexcept
    {
        return items + count;
    }
    constexpr t *begin() noexcept
    {
        return items;
    }
    constexpr t *end() noexcept
    {
        return items + count;
    }
};

/// 标准布局的定长位数组，按 32 位词分段，无 8 字节对齐填充。
template <uint32_t bit_count> struct bitset
{
    static constexpr uint32_t word_count = (bit_count + 31u) / 32u;

    uint32_t words[word_count];

    constexpr void set(uint32_t index) noexcept
    {
        words[index >> 5u] |= (1u << (index & 31u));
    }
    constexpr bool test(uint32_t index) const noexcept
    {
        return (words[index >> 5u] & (1u << (index & 31u))) != 0u;
    }
};

} // namespace nav

#endif
