#ifndef nav_list_hpp
#define nav_list_hpp

#include "nav/types.hpp"

namespace nav
{

/// C 风格单向链表节点（纯聚合，无构造/拷贝/移动开销）。
template <typename t> struct list_node
{
    t value{};
    list_node *next = nullptr;
};

/// 带哨兵头结点的单向链表：`head` 为不存数据的头结点，`head.next` 为首元节点，`tail` 指向尾节点（空表时指向 `&head`）。
template <typename t> struct list
{
    static_assert(__is_trivially_copyable(t));

    list_node<t> head{};
    list_node<t> *tail = &head;
    uint32_t count = 0u;

    list() noexcept = default;
    list(const list &) = delete;
    list &operator=(const list &) = delete;
};

template <typename t> inline void list_push_front(list<t> *l, t value) noexcept
{
    auto *node = new list_node<t>{value, l->head.next};
    if (l->head.next == nullptr)
    {
        l->tail = node;
    }
    l->head.next = node;
    ++l->count;
}

template <typename t> inline void list_push_back(list<t> *l, t value) noexcept
{
    auto *node = new list_node<t>{value, nullptr};
    l->tail->next = node;
    l->tail = node;
    ++l->count;
}

template <typename t> inline void list_concat(list<t> *dst, list<t> *src) noexcept
{
    if (src->head.next == nullptr)
    {
        return;
    }
    dst->tail->next = src->head.next;
    dst->tail = src->tail;
    dst->count += src->count;
    src->head.next = nullptr;
    src->tail = &src->head;
    src->count = 0u;
}

template <typename t> inline void list_free(list<t> *l) noexcept
{
    list_node<t> *cur = l->head.next;
    while (cur != nullptr)
    {
        list_node<t> *next = cur->next;
        delete cur;
        cur = next;
    }
    l->head.next = nullptr;
    l->tail = &l->head;
    l->count = 0u;
}

} // namespace nav

#endif
