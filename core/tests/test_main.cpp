#include "nav/campus_catalog.hpp"
#include "nav/graph.hpp"
#include "nav/planner.hpp"
#include "test_framework.hpp"
#include "wasm_abi.hpp"

#include <stdio.h>

namespace
{

nav::road_info make_road(uint32_t from, uint32_t to, uint32_t distance_cm, bool is_main_avenue, bool has_stairs = false,
                         uint32_t delay_s = 0u) noexcept
{
    return {from, to, distance_cm, is_main_avenue, has_stairs, delay_s};
}

void init_basic_request(nav::plan_request &req, uint32_t start_id, uint32_t end_id, bool is_bike,
                        bool prefer_smooth) noexcept
{
    req.reset();
    req.start = start_id;
    req.end = end_id;
    req.policy = {is_bike, prefer_smooth};
    req.optimize_order = false;
}

const nav::road_info &road_at(const nav::campus_catalog &cat, uint32_t index) noexcept
{
    const auto *cur = cat.roads.head.next;
    for (uint32_t i = 0u; i < index; ++i)
    {
        cur = cur->next;
    }
    return cur->value;
}

/// 构造包含 200 个节点与高阶枢纽节点的合成图，验证动态链表与指针邻接表不受旧静态上限约束。
void init_synthetic_catalog(nav::campus_catalog &cat) noexcept
{
    constexpr uint32_t total_places = 200u;
    cat.alloc_places(total_places);
    cat.library_nodes[2] = 1u;
    cat.library_nodes[8] = 1u;
    cat.place_stops[1] = 10u;
    cat.place_stops[3] = 15u;
    cat.place_stops[4] = 20u;
    cat.place_stops[5] = 25u;
    cat.place_stops[6] = 30u;

    // 低区测试子图：0-1-2(图书馆)-3-4-5-6-7 环线 + 台阶捷径 + 绕图书馆大路 + 图书馆内部连接 2-8。
    nav::list_push_back(&cat.roads, make_road(0u, 1u, 10000u, true));
    nav::list_push_back(&cat.roads, make_road(1u, 2u, 10000u, true));
    nav::list_push_back(&cat.roads, make_road(2u, 3u, 10000u, true));
    nav::list_push_back(&cat.roads, make_road(1u, 3u, 26000u, true));             // 骑行绕开图书馆的大路
    nav::list_push_back(&cat.roads, make_road(0u, 3u, 14250u, false, true, 90u)); // 台阶捷径
    nav::list_push_back(&cat.roads, make_road(3u, 4u, 12000u, true));
    nav::list_push_back(&cat.roads, make_road(4u, 5u, 12000u, true));
    nav::list_push_back(&cat.roads, make_road(5u, 6u, 12000u, true));
    nav::list_push_back(&cat.roads, make_road(6u, 7u, 12000u, true));
    nav::list_push_back(&cat.roads, make_road(0u, 4u, 18000u, false));
    nav::list_push_back(&cat.roads, make_road(2u, 8u, 10000u, false));

    // 高编号节点三角形（180-181-182）与 12 度星形枢纽（150 -> 151..162），验证彻底突破 128 节点与 8 度限制。
    nav::list_push_back(&cat.roads, make_road(180u, 181u, 10000u, true));
    nav::list_push_back(&cat.roads, make_road(180u, 182u, 15000u, true));
    nav::list_push_back(&cat.roads, make_road(182u, 181u, 15000u, true));
    for (uint32_t leaf = 151u; leaf <= 162u; ++leaf)
    {
        nav::list_push_back(&cat.roads, make_road(150u, leaf, 5000u, true));
    }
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
    nav::campus_catalog cat{};
    init_synthetic_catalog(cat);
    const nav::list<nav::directed_edge> empty{};
    const nav::road_info &stair_road = road_at(cat, 4u);
    const nav::directed_edge stair_edge = {stair_road.from, stair_road.to};

    const nav::edge_metrics walk_ok =
        nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes, {false, false}, empty);
    test_expect(!walk_ok.cost.is_unreachable());
    test_expect(walk_ok.travel_time == 114u + 90u);

    test_expect(
        nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes, {false, true}, empty).cost.is_unreachable());
    test_expect(
        nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes, {true, false}, empty).cost.is_unreachable());

    // 步行从馆外进图书馆减权 2500；馆内广场之间不再叠加减权；骑行进图书馆记 library_visits = 1。
    const nav::road_info &lib_road = road_at(cat, 1u);
    const nav::directed_edge into_lib = {lib_road.from, lib_road.to};
    const nav::edge_metrics walk_lib = nav::evaluate_edge(lib_road, into_lib, cat.library_nodes, {false, false}, empty);
    test_expect(!walk_lib.cost.is_unreachable() && walk_lib.cost.weight == 7500u);

    const nav::road_info &inner_lib_road = road_at(cat, 10u);
    const nav::directed_edge inner_lib = {inner_lib_road.from, inner_lib_road.to};
    const nav::edge_metrics walk_inner =
        nav::evaluate_edge(inner_lib_road, inner_lib, cat.library_nodes, {false, false}, empty);
    test_expect(!walk_inner.cost.is_unreachable() && walk_inner.cost.weight == 10000u);

    const nav::edge_metrics bike_lib = nav::evaluate_edge(lib_road, into_lib, cat.library_nodes, {true, false}, empty);
    test_expect(!bike_lib.cost.is_unreachable() && bike_lib.cost.library_visits == 1u);

    nav::list<nav::directed_edge> closed{};
    nav::list_push_back(&closed, stair_edge);
    test_expect(
        nav::evaluate_edge(stair_road, stair_edge, cat.library_nodes, {false, false}, closed).cost.is_unreachable());
    nav::list_free(&closed);
}

void test_routing_waypoints_closures_and_errors()
{
    nav::campus_catalog cat{};
    init_synthetic_catalog(cat);

    nav::plan_request req{};
    nav::planned_route route{};

    // 起点等于终点：0 段路，0 距离。
    init_basic_request(req, 0u, 0u, false, false);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count == 0u &&
                route.totals.total_distance == 0u);

    // 步行最短走台阶捷径 0 -> 3；无台阶偏好避开台阶。
    init_basic_request(req, 0u, 3u, false, false);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count == 1u);
    init_basic_request(req, 0u, 3u, false, true);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count > 1u);

    // 骑行从 1 -> 3 宁可走 260m 大路也不穿 200m 的图书馆（2 号点）。
    init_basic_request(req, 1u, 3u, true, false);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count == 1u);
    test_expect(route.totals.total_distance == 26000u);

    // 5 个途经点乱序输入，自动最优排成 1 -> 3 -> 4 -> 5 -> 6，且停留时间累加正确。
    init_basic_request(req, 0u, 7u, true, false);
    constexpr uint32_t stops[5] = {6u, 3u, 5u, 1u, 4u};
    for (uint32_t id : stops)
    {
        nav::list_push_back(&req.waypoints, id);
    }
    req.optimize_order = true;
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok);
    test_expect(route.totals.waypoint_stop_time == 100u);
    test_expect(route.waypoints.count == 5u);
    test_expect(route.waypoints.places[0] == 1u);
    test_expect(route.waypoints.places[4] == 6u);

    // 高编号节点（180-181-182）单向封路绕行，反向仍可直达。
    init_basic_request(req, 180u, 181u, false, false);
    nav::list_push_back(&req.closures, nav::directed_edge{180u, 181u});
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count == 2u);
    req.start = 181u;
    req.end = 180u;
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count == 1u);

    // 12 度星形枢纽连通性。
    init_basic_request(req, 151u, 162u, true, false);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::ok && route.segments.count == 2u &&
                route.totals.total_distance == 10000u);

    // 孤立节点不可达。
    init_basic_request(req, 0u, 180u, false, false);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::unreachable);

    // 请求参数校验错误。
    init_basic_request(req, 0u, 7u, false, false);
    for (uint32_t i = 1u; i <= 6u; ++i)
    {
        nav::list_push_back(&req.waypoints, i);
    }
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::too_many_waypoints);

    nav::list_free(&req.waypoints);
    nav::list_push_back(&req.waypoints, 0u);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::waypoint_matches_endpoint);

    nav::list_free(&req.waypoints);
    nav::list_push_back(&req.waypoints, 4u);
    nav::list_push_back(&req.waypoints, 4u);
    test_expect(nav::plan_route(cat, req, route) == nav::plan_outcome::duplicate_waypoint);
}

void test_wasm_abi_roundtrip()
{
    test_expect(nav_wasm_init() == nav::wasm_abi_version);

    // 非法输入帧（空地图、越界道路标记）应报错。
    uint32_t *bad_in = nav_wasm_input_buf(3u);
    bad_in[0] = 0u;
    bad_in[1] = 0u;
    bad_in[2] = 0u;
    const uint32_t *bad_load = nav_wasm_load_map(3u);
    test_expect(bad_load[0] == 1u && bad_load[1] == static_cast<uint32_t>(nav::map_load_error::invalid_topology));

    uint32_t *bad_flag = nav_wasm_input_buf(11u);
    bad_flag[0] = 2u;
    bad_flag[1] = 1u;
    bad_flag[2] = 0u;
    bad_flag[3] = 0u;
    bad_flag[4] = 0u;
    bad_flag[5] = 0u;
    bad_flag[6] = 1u;
    bad_flag[7] = 1000u;
    bad_flag[8] = 99u; // 非法 road_class 标记
    bad_flag[9] = 0u;
    bad_flag[10] = 0u;
    const uint32_t *bad_flag_res = nav_wasm_load_map(11u);
    test_expect(bad_flag_res[0] == 1u &&
                bad_flag_res[1] == static_cast<uint32_t>(nav::map_load_error::invalid_topology));

    // 越界端点与自环应在 WASM 边界被拦截。
    uint32_t *bad_end = nav_wasm_input_buf(11u);
    bad_end[0] = 2u;
    bad_end[1] = 1u;
    bad_end[2] = 0u;
    bad_end[3] = 0u;
    bad_end[4] = 0u;
    bad_end[5] = 0u;
    bad_end[6] = 5u; // 越界端点
    bad_end[7] = 1000u;
    bad_end[8] = 1u;
    bad_end[9] = 0u;
    bad_end[10] = 0u;
    const uint32_t *bad_end_res = nav_wasm_load_map(11u);
    test_expect(bad_end_res[0] == 1u && bad_end_res[1] == static_cast<uint32_t>(nav::map_load_error::invalid_topology));

    // 动态编码合成路网并加载。
    nav::campus_catalog cat{};
    init_synthetic_catalog(cat);
    const uint32_t lib_count = 2u;
    const uint32_t map_words = 3u + cat.place_count + lib_count + cat.roads.count * 6u;
    uint32_t *in = nav_wasm_input_buf(map_words);
    uint32_t cur = 0u;
    in[cur++] = cat.place_count;
    in[cur++] = cat.roads.count;
    in[cur++] = lib_count;
    for (uint32_t i = 0u; i < cat.place_count; ++i)
    {
        in[cur++] = cat.place_stops[i];
    }
    in[cur++] = 2u;
    in[cur++] = 8u;
    for (const auto *node = cat.roads.head.next; node != nullptr; node = node->next)
    {
        const nav::road_info &r = node->value;
        in[cur++] = r.from;
        in[cur++] = r.to;
        in[cur++] = r.distance;
        in[cur++] = static_cast<uint32_t>(r.is_main_avenue);
        in[cur++] = static_cast<uint32_t>(r.has_stairs);
        in[cur++] = r.fixed_delay;
    }
    const uint32_t *loaded = nav_wasm_load_map(map_words);
    test_expect(loaded[0] == 0u && loaded[1] == 200u && loaded[2] == 26u);

    // 动态编码路线请求并执行。
    uint32_t *req_in = nav_wasm_input_buf(7u);
    req_in[0] = 0u;
    req_in[1] = 7u;
    req_in[2] = 1u; // is_bike
    req_in[3] = 0u; // prefer_smooth
    req_in[4] = 0u; // optimize_order
    req_in[5] = 0u;
    req_in[6] = 0u;
    const uint32_t *res = nav_wasm_plan_execute(7u);
    test_expect(res[0] == 0u && res[5] > 0u);
}

} // namespace

int main()
{
    test_run(test_route_cost_algebra);
    test_run(test_edge_policy_rules);
    test_run(test_routing_waypoints_closures_and_errors);
    test_run(test_wasm_abi_roundtrip);
    printf("all %u assertions passed.\n", test_assertion_count);
    return EXIT_SUCCESS;
}
