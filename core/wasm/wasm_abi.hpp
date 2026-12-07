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

inline constexpr uint32_t wasm_abi_version = 11u;

enum class map_load_error : uint32_t
{
    invalid_input = 0u,
    invalid_topology = 1u
};

} // namespace nav

extern "C"
{

    uint32_t nav_wasm_init(void);

    uint32_t *nav_wasm_input_buf(uint32_t word_count);
    const uint32_t *nav_wasm_load_map(uint32_t word_count);
    const uint32_t *nav_wasm_plan_execute(uint32_t word_count);

} // extern "C"

#endif
