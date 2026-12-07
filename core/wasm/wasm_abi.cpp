#include "wasm_abi.hpp"

static_assert(__is_standard_layout(nav::map_load_outcome) && __is_trivially_copyable(nav::map_load_outcome));
static_assert(__is_standard_layout(nav::plan_request) && __is_trivially_copyable(nav::plan_request));
static_assert(__is_standard_layout(nav::plan_outcome) && __is_trivially_copyable(nav::plan_outcome));

static_assert(sizeof(nav::map_summary) == 2u * sizeof(uint32_t));
static_assert(sizeof(nav::map_load_outcome) == 3u * sizeof(uint32_t));
static_assert(offsetof(nav::map_load_outcome, payload) == sizeof(uint32_t));
static_assert(sizeof(nav::route_segment) == 5u * sizeof(uint32_t));
static_assert(sizeof(nav::plan_request) == (11u + nav::max_places * nav::place_bitset::word_count) * sizeof(uint32_t));
static_assert(offsetof(nav::plan_request, blocked) == (6u + nav::max_waypoints) * sizeof(uint32_t));
static_assert(offsetof(nav::plan_outcome, payload) == sizeof(uint32_t));
static_assert(offsetof(nav::planned_route, segments) == (4u + nav::max_waypoints) * sizeof(uint32_t));

namespace {

struct {
  nav::campus_catalog catalog;
  uint8_t map_buffer[nav::wasm_map_buffer_capacity];
  nav::map_load_outcome load_outcome;
  nav::plan_request plan_request;
  nav::plan_outcome plan_outcome;
} wasm_arena;

}

extern "C" {

nav_wasm_export("nav_wasm_init") uint32_t nav_wasm_init(void) { return nav::wasm_abi_version; }

nav_wasm_export("nav_wasm_map_buffer_ptr") uint8_t *nav_wasm_map_buffer_ptr(void) { return wasm_arena.map_buffer; }

nav_wasm_export("nav_wasm_map_buffer_cap") uint32_t nav_wasm_map_buffer_cap(void) {
  return nav::wasm_map_buffer_capacity;
}

nav_wasm_export("nav_wasm_load_map") const nav::map_load_outcome *nav_wasm_load_map(uint32_t byte_length) {
  if (byte_length > nav::wasm_map_buffer_capacity) {
    wasm_arena.catalog = {};
    wasm_arena.load_outcome = nav::map_load_outcome::make_err(nav::map_load_error::capacity_exceeded);
  } else {
    wasm_arena.load_outcome =
        nav::parse_campus_json(wasm_arena.map_buffer, static_cast<size_t>(byte_length), wasm_arena.catalog);
  }
  return &wasm_arena.load_outcome;
}

nav_wasm_export("nav_wasm_plan_request_ptr") nav::plan_request *nav_wasm_plan_request_ptr(void) {
  return &wasm_arena.plan_request;
}

nav_wasm_export("nav_wasm_plan_execute") const nav::plan_outcome *nav_wasm_plan_execute(void) {
  wasm_arena.plan_outcome = nav::plan_route(wasm_arena.catalog, wasm_arena.plan_request);
  return &wasm_arena.plan_outcome;
}
}
