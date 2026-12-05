#include "nav/campus_catalog.hpp"
#include "nav/graph.hpp"
#include "nav/planner.hpp"
#include "test_framework.hpp"
#include "wasm_abi.hpp"

#include <stdio.h>
#include <string.h>

namespace {

uint8_t campus_json_bytes[nav::wasm_map_buffer_capacity];
size_t campus_json_len = 0u;
nav::campus_catalog test_catalog{};

void load_campus_json_fixture() {
  FILE *fp = fopen(nav_campus_json_path, "rb");
  test_expect(fp != nullptr);
  campus_json_len = fread(campus_json_bytes, 1u, sizeof(campus_json_bytes), fp);
  const int eof_byte = fgetc(fp);
  fclose(fp);
  test_expect(campus_json_len > 0u && eof_byte == EOF);

  const auto loaded = nav::parse_campus_json(campus_json_bytes, campus_json_len, test_catalog);
  test_expect(loaded.is_ok());
  test_expect(loaded.value().place_count == 127u);
  test_expect(loaded.value().road_count == 186u);
  test_expect(test_catalog.library_id.is_none());
}

nav::plan_request make_basic_request(uint32_t start_id, uint32_t end_id, nav::travel_mode mode,
                                     nav::route_preference preference) noexcept {
  nav::plan_request req{};
  req.start = {start_id};
  req.end = {end_id};
  req.policy = {mode, preference};
  req.order = nav::waypoint_order::fixed;
  return req;
}

void test_json_parser_validation() {
  nav::campus_catalog scratch{};

  const char *bad_syntax = R"({"places": [)";
  auto res = nav::parse_campus_json(reinterpret_cast<const uint8_t *>(bad_syntax), strlen(bad_syntax), scratch);
  test_expect(!res.is_ok() && res.error() == nav::map_load_error::invalid_json);
  test_expect(scratch.place_stops.count == 0u);

  const char *missing_roads = R"({"places": [{"name": "A"}]})";
  res = nav::parse_campus_json(reinterpret_cast<const uint8_t *>(missing_roads), strlen(missing_roads), scratch);
  test_expect(!res.is_ok() && res.error() == nav::map_load_error::missing_field);

  const char *self_loop =
      R"({"places":[{"name":"A"},{"name":"B"}],"roads":[{"from":0,"to":0,"distance_cm":1000,"main":true}]})";
  res = nav::parse_campus_json(reinterpret_cast<const uint8_t *>(self_loop), strlen(self_loop), scratch);
  test_expect(!res.is_ok() && res.error() == nav::map_load_error::invalid_topology);

  const char *dup_road =
      R"({"places":[{"name":"A"},{"name":"B"}],"roads":[{"from":0,"to":1,"distance_cm":1000,"main":true},{"from":1,"to":0,"distance_cm":2000,"main":false}]})";
  res = nav::parse_campus_json(reinterpret_cast<const uint8_t *>(dup_road), strlen(dup_road), scratch);
  test_expect(!res.is_ok() && res.error() == nav::map_load_error::invalid_topology);

  const char *extra_ok =
      R"({"library_id":null,"extra":{"nested":[1,-2.5e2,true,false,null,"x\"y"]},"places":[{"name":"北\"门","stop_minutes":15},{"name":"B"}],"roads":[{"from":0,"to":1,"distance_cm":5000,"main":true}]})";
  res = nav::parse_campus_json(reinterpret_cast<const uint8_t *>(extra_ok), strlen(extra_ok), scratch);
  test_expect(res.is_ok() && res.value().place_count == 2u && res.value().road_count == 1u);
  test_expect(scratch.library_id.is_none());
  test_expect(scratch.place_stops[0].value == 15u && scratch.place_stops[1].value == 0u);
}

void test_route_cost_algebra() {
  const auto unreach = nav::route_cost::unreachable();
  const auto zero = nav::route_cost::zero();
  const nav::route_cost a{0u, {100u}};
  const nav::route_cost b{0u, {200u}};
  const nav::route_cost c_lib{1u, {50u}};

  test_expect(!(unreach < unreach));
  test_expect(!(unreach < zero));
  test_expect(zero < unreach);
  test_expect(a < b);
  test_expect(b < c_lib);

  const auto sum = a + c_lib;
  test_expect(!sum.is_unreachable());
  test_expect(sum.library_visits == 1u);
  test_expect(sum.weight.value == 150u);
  test_expect((a + unreach).is_unreachable());
}

void test_edge_policy_rules() {
  const nav::place_bitset empty[nav::max_places]{};
  const auto &stair_road = test_catalog.roads[144u];
  const nav::directed_edge edge = {stair_road.from, stair_road.to};

  const auto walk_ok = nav::evaluate_edge(stair_road, edge, test_catalog.library_id,
                                          {nav::travel_mode::walk, nav::route_preference::shortest_distance}, empty);
  test_expect(walk_ok.is_some());
  test_expect(walk_ok.value().travel_time.value == 114u + 90u);

  test_expect(nav::evaluate_edge(stair_road, edge, test_catalog.library_id,
                                 {nav::travel_mode::walk, nav::route_preference::accessible_smooth}, empty)
                  .is_none());
  test_expect(nav::evaluate_edge(stair_road, edge, test_catalog.library_id,
                                 {nav::travel_mode::bike, nav::route_preference::shortest_distance}, empty)
                  .is_none());

  nav::place_bitset closed[nav::max_places]{};
  closed[edge.from.value].set(edge.to.value);
  test_expect(nav::evaluate_edge(stair_road, edge, test_catalog.library_id,
                                 {nav::travel_mode::walk, nav::route_preference::shortest_distance}, closed)
                  .is_none());
}

void test_all_pairs_connectivity() {
  constexpr nav::travel_mode modes[2] = {nav::travel_mode::walk, nav::travel_mode::bike};
  constexpr nav::route_preference prefs[2] = {nav::route_preference::shortest_distance,
                                              nav::route_preference::accessible_smooth};

  constexpr uint32_t poi_count = 49u;
  for (auto mode : modes) {
    for (auto pref : prefs) {
      for (uint32_t s = 0u; s < poi_count; ++s) {
        for (uint32_t e = 0u; e < poi_count; ++e) {
          const auto outcome = nav::plan_route(test_catalog, make_basic_request(s, e, mode, pref));
          test_expect(outcome.is_ok());

          const auto &route = outcome.value();
          if (s == e) {
            test_expect(route.segments.count == 0u && route.totals.total_distance.value == 0u);
            continue;
          }
          test_expect(route.segments.count > 0u);
          test_expect(route.segments[0].from.value == s);
          test_expect(route.segments[route.segments.count - 1u].to.value == e);

          uint32_t dist_sum = 0u;
          uint32_t sec_sum = 0u;
          for (uint32_t k = 0u; k < route.segments.count; ++k) {
            dist_sum += route.segments[k].distance.value;
            sec_sum += route.segments[k].travel_time.value;
            if (k > 0u) {
              test_expect(route.segments[k - 1u].to == route.segments[k].from);
            }
          }
          test_expect(dist_sum == route.totals.total_distance.value);
          test_expect(sec_sum == route.totals.travel_time.value);
        }
      }
      for (uint32_t node = poi_count; node < test_catalog.place_stops.count; ++node) {
        test_expect(nav::plan_route(test_catalog, make_basic_request(0u, node, mode, pref)).is_ok());
      }
    }
  }
}

void test_waypoints_closures_and_errors() {
  auto five = make_basic_request(0u, 3u, nav::travel_mode::walk, nav::route_preference::shortest_distance);
  constexpr uint32_t stops[5] = {19u, 31u, 42u, 49u, 103u};
  for (uint32_t id : stops) {
    five.waypoints.push({id});
  }
  five.order = nav::waypoint_order::optimal;
  const auto five_out = nav::plan_route(test_catalog, five);
  test_expect(five_out.is_ok());
  test_expect(five_out.value().totals.waypoint_stop_time.value == 90u);
  test_expect(five_out.value().ordered_waypoints.count == 5u);

  // 覆盖 >= 96 的节点 ID，验证 128 位封路位图的最高 32 位词。
  auto one_way = make_basic_request(125u, 126u, nav::travel_mode::walk, nav::route_preference::shortest_distance);
  one_way.blocked[125u].set(126u);
  test_expect(nav::plan_route(test_catalog, one_way).value().segments.count > 1u);
  one_way.start = {126u};
  one_way.end = {125u};
  test_expect(nav::plan_route(test_catalog, one_way).value().segments.count == 1u);

  auto isolated = make_basic_request(0u, 45u, nav::travel_mode::walk, nav::route_preference::shortest_distance);
  isolated.blocked[0u].set(55u);
  const auto iso_out = nav::plan_route(test_catalog, isolated);
  test_expect(!iso_out.is_ok() && iso_out.error() == nav::plan_failure::unreachable);

  auto bad = make_basic_request(0u, 45u, nav::travel_mode::walk, nav::route_preference::shortest_distance);
  bad.waypoints.count = 6u;
  test_expect(nav::plan_route(test_catalog, bad).error() == nav::plan_failure::too_many_waypoints);
  bad.waypoints.clear();
  bad.waypoints.push({0u});
  test_expect(nav::plan_route(test_catalog, bad).error() == nav::plan_failure::waypoint_matches_endpoint);
  bad.waypoints.clear();
  bad.waypoints.push({120u});
  bad.waypoints.push({120u});
  test_expect(nav::plan_route(test_catalog, bad).error() == nav::plan_failure::duplicate_waypoint);
}

void test_wasm_abi_roundtrip() {
  test_expect(nav_wasm_init() == nav::wasm_abi_version);
  test_expect(campus_json_len <= nav_wasm_map_buffer_cap());
  memcpy(nav_wasm_map_buffer_ptr(), campus_json_bytes, campus_json_len);
  const auto *loaded = nav_wasm_load_map(static_cast<uint32_t>(campus_json_len));
  test_expect(loaded->is_ok());
  test_expect(loaded->value().place_count == 127u);
  test_expect(loaded->value().road_count == 186u);

  *nav_wasm_plan_request_ptr() =
      make_basic_request(0u, 49u, nav::travel_mode::bike, nav::route_preference::shortest_distance);
  const auto *res = nav_wasm_plan_execute();
  test_expect(res->is_ok() && res->value().segments.count > 0u);
}

} // namespace

int main() {
  test_run(load_campus_json_fixture);
  test_run(test_json_parser_validation);
  test_run(test_route_cost_algebra);
  test_run(test_edge_policy_rules);
  test_run(test_all_pairs_connectivity);
  test_run(test_waypoints_closures_and_errors);
  test_run(test_wasm_abi_roundtrip);
  printf("all %u assertions passed.\n", test_assertion_count);
  return EXIT_SUCCESS;
}
