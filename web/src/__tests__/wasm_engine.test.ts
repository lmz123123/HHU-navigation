import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { build_route_latlngs, one_way_arrow_pose, parse_shape_rings } from "../domain/geometry";
import type { place_id } from "../domain/types";
import { create_navigation_engine_from_bytes, type navigation_engine } from "../wasm/engine";

const wasm_path = resolve(process.cwd(), "public/wasm/campus_nav.wasm");
const map_json_path = resolve(process.cwd(), "public/assets/campus.json");
const pid = (n: number) => n as place_id;

describe("wasm navigation engine integration", () => {
  let wasm_bytes: Uint8Array<ArrayBuffer>;
  let map_json_bytes: Uint8Array;
  let engine: navigation_engine;

  beforeAll(async () => {
    wasm_bytes = new Uint8Array(readFileSync(wasm_path));
    map_json_bytes = new Uint8Array(readFileSync(map_json_path));
    engine = await create_navigation_engine_from_bytes(wasm_bytes, map_json_bytes);
  });

  it("loads unified campus.json into unchanged wasm and resolves POIs and multi-entrance areas", () => {
    expect(engine.catalog.places).toHaveLength(130); // 127 graph nodes + 3 multi-entrance areas
    expect(engine.catalog.places.filter((p) => !p.is_junction)).toHaveLength(52);
    expect(engine.catalog.roads).toHaveLength(186);
    expect(engine.geometry.places).toHaveLength(130);
    expect(engine.geometry.roads).toHaveLength(186);

    const lib_id = engine.find_place("  图书馆 ");
    const s_stadium = engine.find_place("南体育场（10号）");
    const n_stadium = engine.find_place("北体育场（43号）");
    expect(lib_id).toBe(127);
    expect(s_stadium).toBe(128);
    expect(n_stadium).toBe(129);
    expect(engine.catalog.places[lib_id!]!.entrances).toHaveLength(4);
    expect(engine.catalog.places[s_stadium!]!.entrances).toHaveLength(3);
    expect(engine.catalog.places[n_stadium!]!.entrances).toHaveLength(3);

    expect(engine.find_place("外环北路·北门口")).toBeNull();
    expect(engine.find_place("图书")).toBeNull();
    expect(engine.find_place("")).toBeNull();
  });

  it("picks the nearest gate for stadiums & library and reroutes to another gate under closure", () => {
    const wgate = engine.find_place("西门（4号门）")!;
    const ngate = engine.find_place("北门（3号门）")!;
    const sgate = engine.find_place("南门（1号门）")!;
    const gym = engine.find_place("体育馆")!;
    const s_courts = engine.find_place("南区球场")!;
    const lib = engine.find_place("图书馆")!;
    const s_stadium = engine.find_place("南体育场（10号）")!;

    // 西门 -> 南体育场：直接走严学路到北口（1段路，不绕东门）
    const w_to_stadium = engine.plan_route({
      start: wgate,
      end: s_stadium,
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(w_to_stadium.tag).toBe("ok");
    if (w_to_stadium.tag === "ok") {
      expect(w_to_stadium.value.segments).toHaveLength(1);
      expect(w_to_stadium.value.segments[0]!.to).toBe(pid(103)); // 严学路·南体育场北口
    }

    // 封掉西门->南体育场北口后，自动改走南口
    const w_to_stadium_blocked = engine.plan_route({
      start: wgate,
      end: s_stadium,
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [{ from: wgate, to: pid(103) }],
    });
    expect(w_to_stadium_blocked.tag).toBe("ok");
    if (w_to_stadium_blocked.tag === "ok") {
      const last_to = w_to_stadium_blocked.value.segments.at(-1)!.to;
      expect(last_to).toBe(pid(111)); // 外环南路·南体育场南口
    }

    // 体育馆 -> 南体育场：走东广场口；南区球场 -> 南体育场：走南口
    const gym_to_stadium = engine.plan_route({
      start: gym,
      end: s_stadium,
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(gym_to_stadium.tag === "ok" && gym_to_stadium.value.segments.at(-1)!.to === pid(108)).toBe(true);

    const courts_to_stadium = engine.plan_route({
      start: s_courts,
      end: s_stadium,
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(courts_to_stadium.tag === "ok" && courts_to_stadium.value.segments.at(-1)!.to === pid(111)).toBe(true);

    // 骑行到图书馆：从北门进北广场、从南门进南广场；北门骑行到南门不穿图书馆广场
    const n_bike_lib = engine.plan_route({
      start: ngate,
      end: lib,
      waypoints: [],
      travel_mode: "bike",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(n_bike_lib.tag === "ok" && n_bike_lib.value.segments.at(-1)!.to === pid(49)).toBe(true);

    const s_bike_lib = engine.plan_route({
      start: sgate,
      end: lib,
      waypoints: [],
      travel_mode: "bike",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(s_bike_lib.tag === "ok" && s_bike_lib.value.segments.at(-1)!.to === pid(50)).toBe(true);

    const bike_n_to_s = engine.plan_route({
      start: ngate,
      end: sgate,
      waypoints: [],
      travel_mode: "bike",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(bike_n_to_s.tag).toBe("ok");
    if (bike_n_to_s.tag === "ok") {
      const lib_nodes = new Set(engine.catalog.places[lib]!.entrances);
      expect(bike_n_to_s.value.segments.some((s) => lib_nodes.has(s.to))).toBe(false);
    }

    // 步行从公教 A/B/F 到公教 C/D/E：因入馆减权 25m，优先经图书馆广场（273m - 25m < 外圈 270m）
    const abf = engine.find_place("公共教学楼（A/B/F区）")!;
    const cde = engine.find_place("公共教学楼（C/D/E区）")!;
    const walk_via_lib = engine.plan_route({
      start: abf,
      end: cde,
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(walk_via_lib.tag).toBe("ok");
    if (walk_via_lib.tag === "ok") {
      const lib_nodes = new Set(engine.catalog.places[lib]!.entrances);
      expect(walk_via_lib.value.segments.some((s) => lib_nodes.has(s.to))).toBe(true);
    }
  });

  it("plans multi-waypoint routes across all 3 multi-entrance areas, respects closures, and maps leaflet geometry", () => {
    const lib = engine.find_place("图书馆")!;
    const s_stadium = engine.find_place("南体育场（10号）")!;
    const n_stadium = engine.find_place("北体育场（43号）")!;
    const canteen1 = engine.find_place("一食堂")!;
    const canteen2 = engine.find_place("二食堂")!;

    // 极端组合：同时经过 3 个多入口大场地 + 2 个食堂（36 次 WASM 调用）
    const five = engine.plan_route({
      start: pid(0),
      end: pid(3),
      waypoints: [canteen1, canteen2, lib, s_stadium, n_stadium],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "optimal",
      closures: [],
    });
    expect(five.tag).toBe("ok");
    if (five.tag === "ok") {
      expect(five.value.waypoint_stop_time).toBe(60);
      expect(five.value.ordered_waypoints).toHaveLength(5);
      expect(new Set(five.value.ordered_waypoints)).toEqual(
        new Set([canteen1, canteen2, lib, s_stadium, n_stadium]),
      );
      const line = build_route_latlngs(five.value, engine.catalog, engine.geometry);
      expect(line.length).toBeGreaterThan(five.value.segments.length);
    }

    const isolated = engine.plan_route({
      start: pid(0),
      end: pid(45),
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [{ from: pid(0), to: pid(55) }],
    });
    expect(isolated).toEqual({ tag: "err", error: "unreachable" });

    const high_id_blocked = engine.plan_route({
      start: pid(125),
      end: pid(126),
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [{ from: pid(125), to: pid(126) }],
    });
    expect(high_id_blocked.tag === "ok" && high_id_blocked.value.segments.length > 1).toBe(true);

    const rings = parse_shape_rings(engine.geometry.places[lib]!.shape);
    expect(rings.length).toBeGreaterThanOrEqual(1);
    expect(rings[0]!.length).toBeGreaterThanOrEqual(3);

    const fwd_arrow = one_way_arrow_pose(engine.geometry.roads[0]!, false);
    const rev_arrow = one_way_arrow_pose(engine.geometry.roads[0]!, true);
    expect(fwd_arrow.deg).not.toBe(rev_arrow.deg);
  });

  it("connects all 49 POIs pairwise and reaches all 127 base nodes across all travel modes and preferences", () => {
    const modes = ["walk", "bike"] as const;
    const prefs = ["shortest_distance", "accessible_smooth"] as const;
    const poi_count = 49;
    const base_node_count = 127;

    for (const travel_mode of modes) {
      for (const preference of prefs) {
        for (let s = 0; s < poi_count; ++s) {
          for (let e = 0; e < poi_count; ++e) {
            const out = engine.plan_route({
              start: pid(s),
              end: pid(e),
              waypoints: [],
              travel_mode,
              preference,
              waypoint_order: "fixed",
              closures: [],
            });
            expect(out.tag).toBe("ok");
            if (out.tag !== "ok") continue;
            if (s === e) {
              expect(out.value.segments).toHaveLength(0);
              expect(out.value.total_distance).toBe(0);
              continue;
            }
            expect(out.value.segments.length).toBeGreaterThan(0);
            expect(out.value.segments[0]!.from).toBe(pid(s));
            expect(out.value.segments.at(-1)!.to).toBe(pid(e));

            let dist_sum = 0;
            let sec_sum = 0;
            for (let k = 0; k < out.value.segments.length; ++k) {
              const seg = out.value.segments[k]!;
              dist_sum += seg.distance;
              sec_sum += seg.travel_time;
              if (k > 0) expect(out.value.segments[k - 1]!.to).toBe(seg.from);
            }
            expect(dist_sum).toBe(out.value.total_distance);
            expect(sec_sum).toBe(out.value.travel_time);
          }
        }
        for (let node = poi_count; node < base_node_count; ++node) {
          const out = engine.plan_route({
            start: pid(0),
            end: pid(node),
            waypoints: [],
            travel_mode,
            preference,
            waypoint_order: "fixed",
            closures: [],
          });
          expect(out.tag).toBe("ok");
        }
      }
    }
  });

  it("rejects invalid waypoint requests and malformed campus json cleanly", async () => {
    const too_many = engine.plan_route({
      start: pid(0),
      end: pid(3),
      waypoints: [pid(4), pid(5), pid(6), pid(7), pid(8), pid(9)],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(too_many).toEqual({ tag: "err", error: "too_many_waypoints" });

    const next = engine.plan_route({
      start: pid(0),
      end: pid(55),
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(next.tag === "ok" && next.value.segments.length === 1).toBe(true);

    const bad_topology = new TextEncoder().encode(
      '{"places":[{"name":"A","anchor":[0,0]}],"roads":[{"from":0,"to":0,"distance_cm":1000,"main":true,"points":[]}]}',
    );
    await expect(create_navigation_engine_from_bytes(wasm_bytes, bad_topology)).rejects.toThrow("invalid_topology");

    // 动态容量：超过旧 128 节点与 8 度限制的 200 节点星形图应正常加载与规划
    const large_places = Array.from({ length: 200 }, (_, i) => ({ name: `P${i}`, anchor: [0, 0] }));
    const large_roads = Array.from({ length: 199 }, (_, i) => ({
      from: i < 12 ? 0 : i,
      to: i + 1,
      distance_cm: 1000,
      main: true,
      points: [[0, 0], [1, 1]],
    }));
    const large_engine = await create_navigation_engine_from_bytes(
      wasm_bytes,
      new TextEncoder().encode(JSON.stringify({ places: large_places, roads: large_roads })),
    );
    const large_route = large_engine.plan_route({
      start: pid(1),
      end: pid(199),
      waypoints: [],
      travel_mode: "bike",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(large_route.tag).toBe("ok");
    if (large_route.tag === "ok") {
      expect(large_route.value.segments.length).toBeGreaterThan(180);
    }
  });
});
