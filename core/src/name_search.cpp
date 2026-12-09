#include "name_search.hpp"

#include <memory>
#include <span>
#include <string_view>

/*
 * 静态平衡二叉搜索树（前缀剪枝查询）
 *
 * 1. 建树：对调用方已按 key 字典序排好序的切片，每次取中点作根、左右半段递归建树，
 *    得到树高为 O(log M) 的严格平衡 BST，无需动态插入与旋转。
 * 2. 前缀查询：利用 BST 的有序性做剪枝中序遍历：
 *    - 当前节点 key 以 query 为前缀：左右子树都可能还有命中，两边都查并收集 value；
 *    - 当前节点 key < query 且不以 query 开头：左子树全部 < query，不可能命中，只走右子树；
 *    - 当前节点 key > query 且不以 query 开头：右子树全部 > key，也不可能以 query 开头，只走左子树。
 */

namespace nav
{

struct bst_tree
{
    std::u32string_view key;
    uint32_t value;
    std::unique_ptr<bst_tree> left{};
    std::unique_ptr<bst_tree> right{};
};

namespace
{

/// 从已按字典序排好序的切片取中点递归构造严格平衡 BST。
std::unique_ptr<bst_tree> build_balanced_bst(std::span<const bst_entry> sorted) noexcept
{
    if (sorted.empty())
    {
        return nullptr;
    }
    const size_t mid = sorted.size() / 2u;
    const bst_entry &e = sorted[mid];
    return std::make_unique<bst_tree>(bst_tree{
        {e.key, e.key_len},
        e.value,
        build_balanced_bst(sorted.first(mid)),
        build_balanced_bst(sorted.subspan(mid + 1u)),
    });
}

/// 在 BST 中按前缀剪枝中序收集所有命中节点的 value。
void collect_prefix_matches(const bst_tree *node, std::u32string_view query, uint32_t *&out) noexcept
{
    if (node == nullptr)
    {
        return;
    }
    if (node->key.starts_with(query))
    {
        collect_prefix_matches(node->left.get(), query, out);
        *out++ = node->value;
        collect_prefix_matches(node->right.get(), query, out);
    }
    else if (node->key < query)
    {
        collect_prefix_matches(node->right.get(), query, out);
    }
    else
    {
        collect_prefix_matches(node->left.get(), query, out);
    }
}

} // namespace

} // namespace nav

extern "C"
{

    nav::bst_tree *nav_bst_create(const nav::bst_entry *sorted_entries, uint32_t count) noexcept
    {
        return nav::build_balanced_bst({sorted_entries, count}).release();
    }

    uint32_t nav_bst_prefix_search(const nav::bst_tree *tree, const char32_t *query, uint32_t query_len,
                                   uint32_t *out_values) noexcept
    {
        uint32_t *end = out_values;
        nav::collect_prefix_matches(tree, {query, query_len}, end);
        return static_cast<uint32_t>(end - out_values);
    }

    void nav_bst_destroy(nav::bst_tree *tree) noexcept
    {
        delete tree;
    }

} // extern "C"
