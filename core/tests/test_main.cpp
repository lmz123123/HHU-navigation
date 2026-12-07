#include "nav/campus_catalog.hpp"
#include "nav/graph.hpp"
#include "nav/planner.hpp"
#include "test_framework.hpp"
#include "wasm_abi.hpp"

#include <stdio.h>

namespace
{

nav::road_info make_road(uint32_t from, uint32_t to, uint32_t distance_cm, nav::road_class kind,
                         nav::road_surface surface = nav::road_surface::level, uint32_t delay_s = 0u) noexcept
{
    return {from, to, distance_cm, kind, surface, delay_s};
}

nav::plan_request make_basic_request(uint32_t start_id, uint32_t end_id, nav::travel_mode mode,
                                     nav::route_preference preference) noexcept
{
    nav::plan_request req{};
    req.start = start_id;
    req.end = end_id;
    req.policy = {mode, preference};
    req.order = nav::waypoint_order::fixed;
    return req;
}

/// 构造一个小规模合成图，同时填充 128 个节点以覆盖高位 bitset（>= 96）。
nav::campus_catalog make_synthetic_catalog() noexcept
{
    nav::campus_catalog cat{};
    cat.library_nodes.set(2u);
    cat.library_nodes.set(8u);
    for (uint32_t i = 0u; i < nav::max_places; ++i)
    {
        cat.place_stops.push(0u);
    }
    cat.place_stops[1] = 10u;
    cat.place_stops[3] = 15u;
    cat.place_stops[4] = 20u;
    cat.place_stops[5] = 25u;
    cat.place_stops[6] = 30u;

    // 低区测试子图：0-1-2(图书馆)-3-4-5-6 环线 + 台阶捷径 + 绕图书馆大路 + 图书馆内部连接 2-8。
    cat.roads.push(make_road(0u, 1u, 10000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(1u, 2u, 10000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(2u, 3u, 10000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(1u, 3u, 26000u, nav::road_class::main_avenue)); // 骑行绕开图书馆的大路
    cat.roads.push(make_road(0u, 3u, 14250u, nav::road_class::minor_path, nav::road_surface::stairs, 90u)); // 台阶捷径
    cat.roads.push(make_road(3u, 4u, 12000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(4u, 5u, 12000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(5u, 6u, 12000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(6u, 7u, 12000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(0u, 4u, 18000u, nav::road_class::minor_path));
    cat.roads.push(make_road(2u, 8u, 10000u, nav::road_class::minor_path));

    // 高位节点三角形（125-126-127），验证 128 位封路位图的第 4 个 32 位词。
    cat.roads.push(make_road(125u, 126u, 10000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(125u, 127u, 15000u, nav::road_class::main_avenue));
    cat.roads.push(make_road(127u, 126u, 15000u, nav::road_class::main_avenue));
    return cat;
}

void test_catalog_validation()
{
    const auto valid = make_synthetic_catalog();
    auto res = nav::validate_catalog(valid);
    test_expect(res.has_value());
    test_expect(res->place_count == nav::max_places);
    test_expect(res->road_count == 14u);

    nav::campus_catalog empty{};
    res = nav::validate_catalog(empty);
    test_expect(!res && res.error() == nav::map_load_error::invalid_topology);

    auto over_places = valid;
    over_places.place_stops.count = nav::max_places + 1u;
    res = nav::validate_catalog(over_places);
    test_expect(!res && res.error() == nav::map_load_error::capacity_exceeded);

    auto over_roads = valid;
    over_roads.roads.count = nav::max_roads + 1u;
    res = nav::validate_catalog(over_roads);
    test_expect(!res && res.error() == nav::map_load_error::capacity_exceeded);

    nav::campus_catalog bad_lib{};
    bad_lib.place_stops.push(0u);
    bad_lib.place_stops.push(0u);
    bad_lib.library_nodes.set(2u);
    res = nav::validate_catalog(bad_lib);
    test_expect(!res && res.error() == nav::map_load_error::invalid_topology);

    nav::campus_catalog self_loop{};
    self_loop.place_stops.push(0u);
    self_loop.roads.push(make_road(0u, 0u, 1000u, nav::road_class::main_avenue));
    res = nav::validate_catalog(self_loop);
    test_expect(!res && res.error() == nav::map_load_error::invalid_topology);

    nav::campus_catalog dup_road{};
    dup_road.place_stops.push(0u);
    dup_road.place_stops.push(0u);
    dup_road.roads.push(make_road(0u, 1u, 1000u, nav::road_class::main_avenue));
    dup_road.roads.push(make_road(1u, 0u, 2000u, nav::road_class::minor_path));
    res = nav::validate_catalog(dup_road);
    test_expect(!res && res.error() == nav::map_load_error::invalid_topology);

    nav::campus_catalog bad_enum{};
    bad_enum.place_stops.push(0u);
    bad_enum.place_stops.push(0u);
    bad_enum.roads.push(make_road(0u, 1u, 1000u, static_cast<nav::road_class>(99u)));
    res = nav::validate_catalog(bad_enum);
    test_expect(!res && res.error() == nav::map_load_error::invalid_topology);

    nav::campus_catalog over_degree{};
    for (uint32_t i = 0u; i <= nav::max_place_degree + 1u; ++i)
    {
        over_degree.place_stops.push(0u);
    }
    for (uint32_t i = 1u; i <= nav::max_place_degree + 1u; ++i)
    {
        over_degree.roads.push(make_road(0u, i, 1000u, nav::road_class::main_avenue));
    }
    res = nav::validate_catalog(over_degree);
    test_expect(!res && res.error() == nav::map_load_error::invalid_topology);
}

void test_route_cost_algebra()
{
    const auto unreach = nav::route_cost::unreachable();
    const auto zero = nav::route_cost::zero();
    const nav::route_cost a{0u, 100u};
    const nav::route_cost b{0u, 200u};
    const nav::route_cost c_lib{1u, 50u};

    test_expect(!(unreach < unreach));
    test_expect(!(unreach < zero));
    test_expect(zero < unreach);
    test_expect(a < b);
    test_expect(b < c_lib);

    const auto sum = a + c_lib;
    test_expect(!sum.is_unreachable());
    test_expect(sum.library_visits == 1u);
    test_expect(sum.weight == 150u);
    test_expect((a + unreach).is_unreachable());
}

void test_edge_policy_rules()
{
    const auto cat = make_synthetic_catalog();
    const nav::place_bitset empty[nav::max_places]{};
    const auto &stair_road = cat.roads[4u];
    const nav::directed_edge stair_edge = {stair_road.from, stair_road.to};

    const auto walk_ok = nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes,
                                            {nav::travel_mode::walk, nav::route_preference::shortest_distance}, empty);
    test_expect(walk_ok.has_value());
    test_expect(walk_ok->travel_time == 114u + 90u);

    test_expect(!nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes,
                                    {nav::travel_mode::walk, nav::route_preference::accessible_smooth}, empty)
                     .has_value());
    test_expect(!nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes,
                                    {nav::travel_mode::bike, nav::route_preference::shortest_distance}, empty)
                     .has_value());

    // 步行从馆外进图书馆减权 2500；馆内广场之间不再叠加减权；骑行进图书馆记 library_visits = 1。
    const auto &lib_road = cat.roads[1u];
    const nav::directed_edge into_lib = {lib_road.from, lib_road.to};
    const auto walk_lib = nav::evaluate_edge(lib_road, into_lib, cat.library_nodes,
                                             {nav::travel_mode::walk, nav::route_preference::shortest_distance}, empty);
    test_expect(walk_lib.has_value() && walk_lib->cost.weight == 7500u);

    const auto &inner_lib_road = cat.roads[10u];
    const nav::directed_edge inner_lib = {inner_lib_road.from, inner_lib_road.to};
    const auto walk_inner =
        nav::evaluate_edge(inner_lib_road, inner_lib, cat.library_nodes,
                           {nav::travel_mode::walk, nav::route_preference::shortest_distance}, empty);
    test_expect(walk_inner.has_value() && walk_inner->cost.weight == 10000u);

    const auto bike_lib = nav::evaluate_edge(lib_road, into_lib, cat.library_nodes,
                                             {nav::travel_mode::bike, nav::route_preference::shortest_distance}, empty);
    test_expect(bike_lib.has_value() && bike_lib->cost.library_visits == 1u);

    nav::place_bitset closed[nav::max_places]{};
    closed[stair_edge.from].set(stair_edge.to);
    test_expect(!nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes,
                                    {nav::travel_mode::walk, nav::route_preference::shortest_distance}, closed)
                     .has_value());
}

void test_routing_waypoints_closures_and_errors()
{
    const auto cat = make_synthetic_catalog();

    // 起点等于终点：0 段路，0 距离。
    const auto same = nav::plan_route(
        cat, make_basic_request(0u, 0u, nav::travel_mode::walk, nav::route_preference::shortest_distance));
    test_expect(same.has_value() && same->segments.count == 0u && same->totals.total_distance == 0u);

    // 步行最短走台阶捷径 0 -> 3；无台阶偏好避开台阶。
    const auto walk_short = nav::plan_route(
        cat, make_basic_request(0u, 3u, nav::travel_mode::walk, nav::route_preference::shortest_distance));
    test_expect(walk_short.has_value() && walk_short->segments.count == 1u);
    const auto walk_smooth = nav::plan_route(
        cat, make_basic_request(0u, 3u, nav::travel_mode::walk, nav::route_preference::accessible_smooth));
    test_expect(walk_smooth.has_value() && walk_smooth->segments.count > 1u);

    // 骑行从 1 -> 3 宁可走 260m 大路也不穿 200m 的图书馆（2 号点）。
    const auto bike_detour = nav::plan_route(
        cat, make_basic_request(1u, 3u, nav::travel_mode::bike, nav::route_preference::shortest_distance));
    test_expect(bike_detour.has_value() && bike_detour->segments.count == 1u);
    test_expect(bike_detour->totals.total_distance == 26000u);

    // 5 个途经点乱序输入，自动最优排成 1 -> 3 -> 4 -> 5 -> 6，且停留时间累加正确。
    auto five = make_basic_request(0u, 7u, nav::travel_mode::bike, nav::route_preference::shortest_distance);
    constexpr uint32_t stops[5] = {6u, 3u, 5u, 1u, 4u};
    for (uint32_t id : stops)
    {
        five.waypoints.push(id);
    }
    five.order = nav::waypoint_order::optimal;
    const auto five_out = nav::plan_route(cat, five);
    test_expect(five_out.has_value());
    test_expect(five_out->totals.waypoint_stop_time == 100u);
    test_expect(five_out->ordered_waypoints.count == 5u);
    test_expect(five_out->ordered_waypoints[0] == 1u);
    test_expect(five_out->ordered_waypoints[4] == 6u);

    // 覆盖 >= 96 的节点 ID，验证 128 位封路位图的最高 32 位词。
    auto one_way = make_basic_request(125u, 126u, nav::travel_mode::walk, nav::route_preference::shortest_distance);
    one_way.blocked[125u].set(126u);
    const auto one_way_fwd = nav::plan_route(cat, one_way);
    test_expect(one_way_fwd.has_value() && one_way_fwd->segments.count == 2u);
    one_way.start = 126u;
    one_way.end = 125u;
    const auto one_way_rev = nav::plan_route(cat, one_way);
    test_expect(one_way_rev.has_value() && one_way_rev->segments.count == 1u);

    // 孤立节点不可达。
    const auto iso = nav::plan_route(
        cat, make_basic_request(0u, 125u, nav::travel_mode::walk, nav::route_preference::shortest_distance));
    test_expect(!iso && iso.error() == nav::plan_failure::unreachable);

    // 请求参数校验错误。
    auto bad = make_basic_request(0u, 7u, nav::travel_mode::walk, nav::route_preference::shortest_distance);
    bad.waypoints.count = 6u;
    test_expect(nav::plan_route(cat, bad).error() == nav::plan_failure::too_many_waypoints);
    bad.waypoints.clear();
    bad.waypoints.push(0u);
    test_expect(nav::plan_route(cat, bad).error() == nav::plan_failure::waypoint_matches_endpoint);
    bad.waypoints.clear();
    bad.waypoints.push(4u);
    bad.waypoints.push(4u);
    test_expect(nav::plan_route(cat, bad).error() == nav::plan_failure::duplicate_waypoint);
}

void test_wasm_abi_roundtrip()
{
    test_expect(nav_wasm_init() == nav::wasm_abi_version);

    // 非法目录应报错并清空生效目录。
    *nav_wasm_catalog_ptr() = {};
    const auto *bad_load = nav_wasm_load_map();
    test_expect(!bad_load->is_ok() && bad_load->error() == nav::map_load_error::invalid_topology);

    // 直接写入纯结构体并加载。
    *nav_wasm_catalog_ptr() = make_synthetic_catalog();
    const auto *loaded = nav_wasm_load_map();
    test_expect(loaded->is_ok());
    test_expect(loaded->value().place_count == nav::max_places);
    test_expect(loaded->value().road_count == 14u);

    *nav_wasm_plan_request_ptr() =
        make_basic_request(0u, 7u, nav::travel_mode::bike, nav::route_preference::shortest_distance);
    const auto *res = nav_wasm_plan_execute();
    test_expect(res->is_ok() && res->value().segments.count > 0u);
}

} // namespace

int main()
{
    test_run(test_catalog_validation);
    test_run(test_route_cost_algebra);
    test_run(test_edge_policy_rules);
    test_run(test_routing_waypoints_closures_and_errors);
    test_run(test_wasm_abi_roundtrip);
    printf("all %u assertions passed.\n", test_assertion_count);
    return EXIT_SUCCESS;
}
