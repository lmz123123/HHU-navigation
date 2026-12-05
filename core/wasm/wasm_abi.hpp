#ifndef nav_wasm_abi_hpp
#define nav_wasm_abi_hpp

#include "nav/planner.hpp"

#if defined(nav_target_wasm) && defined(__clang__)
#define nav_wasm_export(symbol_name) __attribute__((visibility("default"), export_name(symbol_name)))
#else
#define nav_wasm_export(symbol_name)
#endif

namespace nav {

inline constexpr uint32_t wasm_abi_version = 8u;
inline constexpr uint32_t wasm_map_buffer_capacity = 65536u;

} // namespace nav

extern "C" {

uint32_t nav_wasm_init(void);

uint8_t *nav_wasm_map_buffer_ptr(void);
uint32_t nav_wasm_map_buffer_cap(void);
const nav::map_load_outcome *nav_wasm_load_map(uint32_t byte_length);

nav::plan_request *nav_wasm_plan_request_ptr(void);
const nav::plan_outcome *nav_wasm_plan_execute(void);

} // extern "C"

#endif
