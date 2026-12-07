#ifndef nav_wasm_abi_hpp
#define nav_wasm_abi_hpp

#include "nav/planner.hpp"

#if defined(nav_target_wasm) && defined(__clang__)
#define nav_wasm_export(symbol_name) __attribute__((visibility("default"), export_name(symbol_name)))
#else
#define nav_wasm_export(symbol_name)
#endif

namespace nav
{

inline constexpr uint32_t wasm_abi_version = 10u;

enum class wasm_result_tag : uint32_t
{
    ok = 0u,
    err = 1u
};

/// 显式标准布局的 WASM 返回槽，用于承接 `std::expected<t, e>` 跨线性内存边界。
template <typename t, typename e> struct wasm_result
{
    wasm_result_tag tag;
    union {
        t ok;
        e err;
    } payload;

    static constexpr wasm_result from_expected(const std::expected<t, e> &outcome) noexcept
    {
        wasm_result res{};
        if (outcome.has_value())
        {
            res.tag = wasm_result_tag::ok;
            res.payload.ok = *outcome;
        }
        else
        {
            res.tag = wasm_result_tag::err;
            res.payload.err = outcome.error();
        }
        return res;
    }

    constexpr bool is_ok() const noexcept
    {
        return tag == wasm_result_tag::ok;
    }
    constexpr const t &value() const noexcept
    {
        return payload.ok;
    }
    constexpr e error() const noexcept
    {
        return payload.err;
    }
};

using wasm_map_load_result = wasm_result<map_summary, map_load_error>;
using wasm_plan_result = wasm_result<planned_route, plan_failure>;

} // namespace nav

extern "C"
{

    uint32_t nav_wasm_init(void);

    nav::campus_catalog *nav_wasm_catalog_ptr(void);
    const nav::wasm_map_load_result *nav_wasm_load_map(void);

    nav::plan_request *nav_wasm_plan_request_ptr(void);
    const nav::wasm_plan_result *nav_wasm_plan_execute(void);

} // extern "C"

#endif
