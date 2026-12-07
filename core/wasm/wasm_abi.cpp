#include "wasm_abi.hpp"

// 编译期检查跨 WASM 边界的结构体大小和字段偏移，要和前端 codec.ts 对得上。
static_assert(__is_standard_layout(nav::campus_catalog) && __is_trivially_copyable(nav::campus_catalog));
static_assert(__is_standard_layout(nav::wasm_map_load_result) && __is_trivially_copyable(nav::wasm_map_load_result));
static_assert(__is_standard_layout(nav::plan_request) && __is_trivially_copyable(nav::plan_request));
static_assert(__is_standard_layout(nav::wasm_plan_result) && __is_trivially_copyable(nav::wasm_plan_result));

static_assert(sizeof(nav::place_bitset) == nav::place_bitset::word_count * sizeof(uint32_t));
static_assert(sizeof(nav::road_info) == 6u * sizeof(uint32_t));
static_assert(offsetof(nav::campus_catalog, library_nodes) == 0u);
static_assert(offsetof(nav::campus_catalog, place_stops) == nav::place_bitset::word_count * sizeof(uint32_t));
static_assert(offsetof(nav::campus_catalog, roads) ==
              (nav::place_bitset::word_count + 1u + nav::max_places) * sizeof(uint32_t));
static_assert(sizeof(nav::campus_catalog) ==
              (nav::place_bitset::word_count + 2u + nav::max_places + nav::max_roads * 6u) * sizeof(uint32_t));

static_assert(sizeof(nav::map_summary) == 2u * sizeof(uint32_t));
static_assert(sizeof(nav::wasm_map_load_result) == 3u * sizeof(uint32_t));
static_assert(offsetof(nav::wasm_map_load_result, payload) == sizeof(uint32_t));
static_assert(sizeof(nav::route_segment) == 5u * sizeof(uint32_t));
static_assert(sizeof(nav::plan_request) == (11u + nav::max_places * nav::place_bitset::word_count) * sizeof(uint32_t));
static_assert(offsetof(nav::plan_request, blocked) == (6u + nav::max_waypoints) * sizeof(uint32_t));
static_assert(offsetof(nav::wasm_plan_result, payload) == sizeof(uint32_t));
static_assert(offsetof(nav::planned_route, segments) == (4u + nav::max_waypoints) * sizeof(uint32_t));

namespace
{

struct
{
    nav::campus_catalog catalog_input;
    nav::campus_catalog catalog;
    nav::wasm_map_load_result load_outcome;
    nav::plan_request plan_request;
    nav::wasm_plan_result plan_outcome;
} wasm_arena;

} // namespace

extern "C"
{

    nav_wasm_export("nav_wasm_init") uint32_t nav_wasm_init(void)
    {
        return nav::wasm_abi_version;
    }

    nav_wasm_export("nav_wasm_catalog_ptr") nav::campus_catalog *nav_wasm_catalog_ptr(void)
    {
        return &wasm_arena.catalog_input;
    }

    /// 校验静态输入槽里的校园路网结构体；合法时提交到生效目录，不合法时清空生效目录。
    ///
    /// # Returns
    /// 指向静态结果槽 `wasm_map_load_result` 的指针。
    nav_wasm_export("nav_wasm_load_map") const nav::wasm_map_load_result *nav_wasm_load_map(void)
    {
        const auto outcome = nav::validate_catalog(wasm_arena.catalog_input);
        wasm_arena.load_outcome = nav::wasm_map_load_result::from_expected(outcome);
        if (outcome.has_value())
        {
            wasm_arena.catalog = wasm_arena.catalog_input;
        }
        else
        {
            wasm_arena.catalog = {};
        }
        return &wasm_arena.load_outcome;
    }

    nav_wasm_export("nav_wasm_plan_request_ptr") nav::plan_request *nav_wasm_plan_request_ptr(void)
    {
        return &wasm_arena.plan_request;
    }

    /// 按静态请求槽里的参数执行一次路线规划，结果写进静态结果槽。
    ///
    /// # Returns
    /// 指向静态结果槽 `wasm_plan_result` 的指针。
    nav_wasm_export("nav_wasm_plan_execute") const nav::wasm_plan_result *nav_wasm_plan_execute(void)
    {
        wasm_arena.plan_outcome =
            nav::wasm_plan_result::from_expected(nav::plan_route(wasm_arena.catalog, wasm_arena.plan_request));
        return &wasm_arena.plan_outcome;
    }

} // extern "C"
