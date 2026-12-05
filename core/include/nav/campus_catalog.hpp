#ifndef nav_campus_catalog_hpp
#define nav_campus_catalog_hpp

#include "nav/types.hpp"

namespace nav {

/// 校园路网数据，仅保存导航计算需要的地点停靠时长、图书馆编号和道路表。
struct campus_catalog {
  option<place_id> library_id;
  fixed_vec<minutes, max_places> place_stops;
  fixed_vec<road_info, max_roads> roads;
};

struct map_summary {
  uint32_t place_count;
  uint32_t road_count;
};

enum class map_load_error : uint32_t {
  invalid_json = 0u,
  missing_field = 1u,
  capacity_exceeded = 2u,
  invalid_topology = 3u
};

using map_load_outcome = expected<map_summary, map_load_error>;

map_load_outcome parse_campus_json(const uint8_t *utf8_json, size_t byte_length, campus_catalog &out_catalog) noexcept;

} // namespace nav

#endif
