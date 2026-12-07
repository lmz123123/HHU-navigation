#ifndef nav_campus_catalog_hpp
#define nav_campus_catalog_hpp

#include "nav/list.hpp"

namespace nav
{

/// 校园路网数据：顶点属性按顶点编号存表，无向道路用单向链表存储。
struct campus_catalog
{
    uint32_t place_count = 0u;
    uint8_t *library_nodes = nullptr;
    minutes *place_stops = nullptr;
    list<road_info> roads{};

    campus_catalog() noexcept = default;

    ~campus_catalog() noexcept
    {
        reset();
    }

    campus_catalog(const campus_catalog &) = delete;
    campus_catalog &operator=(const campus_catalog &) = delete;

    void alloc_places(uint32_t count) noexcept
    {
        reset();
        place_count = count;
        if (count == 0u)
        {
            return;
        }
        library_nodes = new uint8_t[count]{};
        place_stops = new minutes[count]{};
    }

    void reset() noexcept
    {
        delete[] library_nodes;
        delete[] place_stops;
        list_free(&roads);
        place_count = 0u;
        library_nodes = nullptr;
        place_stops = nullptr;
    }
};

} // namespace nav

#endif
