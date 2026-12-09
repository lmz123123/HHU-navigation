#ifndef nav_name_search_hpp
#define nav_name_search_hpp

#include <stdint.h>

namespace nav
{

/// 一条键值对（字符切片由调用方在树存活期间保活）。
struct bst_entry
{
    const char32_t *key;
    uint32_t key_len;
    uint32_t value;
};

struct bst_tree;

} // namespace nav

extern "C"
{

    /// 用已按 key 升序排列的 `sorted_entries[0..count)` 中点递归构建平衡 BST。
    nav::bst_tree *nav_bst_create(const nav::bst_entry *sorted_entries, uint32_t count) noexcept;

    /// 在平衡 BST 中剪枝查找所有以 `query[0..query_len)` 为前缀的节点，将 `value` 写入 `out_values`。
    uint32_t nav_bst_prefix_search(const nav::bst_tree *tree, const char32_t *query, uint32_t query_len,
                                   uint32_t *out_values) noexcept;

    void nav_bst_destroy(nav::bst_tree *tree) noexcept;

} // extern "C"

#endif
