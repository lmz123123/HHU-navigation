#ifndef nav_campus_catalog_hpp
#define nav_campus_catalog_hpp

#include "nav/types.hpp"

#include <expected>

namespace nav
{

/// 校园路网数据，仅保存导航计算需要的图书馆节点集合、地点停靠时长和道路表。
/// 标准布局且不含指针，直接放进 WASM 线性内存供前端填写。
struct campus_catalog
{
    place_bitset library_nodes;
    fixed_vec<minutes, max_places> place_stops;
    fixed_vec<road_info, max_roads> roads;
};

struct map_summary
{
    uint32_t place_count;
    uint32_t road_count;
};

enum class map_load_error : uint32_t
{
    capacity_exceeded = 0u,
    invalid_topology = 1u
};

using map_load_outcome = std::expected<map_summary, map_load_error>;

map_load_outcome validate_catalog(const campus_catalog &catalog) noexcept;

} // namespace nav

#endif
