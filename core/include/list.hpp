#ifndef nav_list_hpp
#define nav_list_hpp

#include <stddef.h>

namespace nav
{

/// 单向链表节点。
template <typename t> struct list_node
{
    t value{};
    list_node *next = nullptr;
};

/// 带哨兵头结点的单向链表：`head.next` 为首元节点。
template <typename t> struct list
{
    static_assert(__is_trivially_copyable(t));

    struct const_iterator
    {
        using difference_type = ptrdiff_t;
        using value_type = t;

        const list_node<t> *node = nullptr;

        const t &operator*() const noexcept
        {
            return node->value;
        }

        const_iterator &operator++() noexcept
        {
            node = node->next;
            return *this;
        }

        const_iterator operator++(int) noexcept
        {
            const_iterator prev = *this;
            node = node->next;
            return prev;
        }

        bool operator==(const const_iterator &) const noexcept = default;
    };

    list_node<t> head{};

    list() noexcept = default;
    ~list() noexcept
    {
        clear();
    }
    list(const list &) = delete;
    list &operator=(const list &) = delete;

    void push_front(t value) noexcept
    {
        head.next = new list_node<t>{value, head.next};
    }

    void clear() noexcept
    {
        list_node<t> *cur = head.next;
        while (cur != nullptr)
        {
            list_node<t> *next = cur->next;
            delete cur;
            cur = next;
        }
        head.next = nullptr;
    }

    const_iterator begin() const noexcept
    {
        return {head.next};
    }

    const_iterator end() const noexcept
    {
        return {nullptr};
    }
};

} // namespace nav

#endif
