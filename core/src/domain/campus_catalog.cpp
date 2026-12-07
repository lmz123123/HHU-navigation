#include "nav/campus_catalog.hpp"

namespace nav
{
namespace
{

inline constexpr uint32_t max_road_distance_cm = 10000000u;

} // namespace

/// 校验传入的路网结构体是否满足容量与拓扑不变式。
///
/// # Arguments
/// - `catalog`: 待校验的校园地图数据。
///
/// # Returns
/// 合法返回地点数和道路数，不合法返回对应的错误码。
map_load_outcome validate_catalog(const campus_catalog &catalog) noexcept
{
    const uint32_t place_count = catalog.place_stops.count;
    const uint32_t road_count = catalog.roads.count;
    if (place_count > max_places || road_count > max_roads)
    {
        return std::unexpected(map_load_error::capacity_exceeded);
    }
    if (place_count == 0u)
    {
        return std::unexpected(map_load_error::invalid_topology);
    }
    for (uint32_t i = place_count; i < max_places; ++i)
    {
        if (catalog.library_nodes.test(i))
        {
            return std::unexpected(map_load_error::invalid_topology);
        }
    }

    // seen[u] 的第 v 位记录无向边 (u, v) 是否已出现（防重边），degree 统计每个点的度数。
    uint32_t degree[max_places]{};
    place_bitset seen[max_places]{};
    for (uint32_t i = 0u; i < road_count; ++i)
    {
        const road_info &road = catalog.roads[i];
        if (road.from >= place_count || road.to >= place_count)
        {
            return std::unexpected(map_load_error::invalid_topology);
        }
        if (road.from == road.to || road.distance == 0u || road.distance > max_road_distance_cm)
        {
            return std::unexpected(map_load_error::invalid_topology);
        }
        if (static_cast<uint32_t>(road.kind) > static_cast<uint32_t>(road_class::main_avenue) ||
            static_cast<uint32_t>(road.surface) > static_cast<uint32_t>(road_surface::stairs))
        {
            return std::unexpected(map_load_error::invalid_topology);
        }
        if (seen[road.from].test(road.to))
        {
            return std::unexpected(map_load_error::invalid_topology);
        }
        seen[road.from].set(road.to);
        seen[road.to].set(road.from);
        ++degree[road.from];
        ++degree[road.to];
    }

    for (uint32_t i = 0u; i < place_count; ++i)
    {
        if (degree[i] > max_place_degree)
        {
            return std::unexpected(map_load_error::invalid_topology);
        }
    }
    return map_summary{place_count, road_count};
}

} // namespace nav
