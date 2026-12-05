import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import {
  build_one_way_arrow_path,
  build_road_polylines,
  build_route_svg_path,
  find_overlapping_roads,
} from "../domain/geometry";
import type { place_id, road_id } from "../domain/types";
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

  it("loads unified campus.json into wasm and resolves exact place names", () => {
    expect(engine.catalog.places).toHaveLength(25);
    expect(engine.catalog.roads).toHaveLength(57);
    expect(engine.geometry.places).toHaveLength(25);
    expect(engine.geometry.roads).toHaveLength(57);
    expect(engine.find_place("  图书馆 ")).toBe(4);
    expect(engine.find_place("图书")).toBeNull();
    expect(engine.find_place("")).toBeNull();
  });

  it("plans multi-waypoint routes, respects closures, and renders svg geometry", () => {
    const polylines = build_road_polylines(engine.geometry);

    const five = engine.plan_route({
      start: pid(0),
      end: pid(3),
      waypoints: [pid(19), pid(15), pid(17), pid(4), pid(20)],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "optimal",
      closures: [],
    });
    expect(five.tag).toBe("ok");
    if (five.tag === "ok") {
      expect(five.value.waypoint_stop_time).toBe(90);
      expect(five.value.ordered_waypoints).toHaveLength(5);
      const path = build_route_svg_path(five.value, engine.catalog, polylines);
      expect(path.startsWith("M")).toBe(true);
      expect(path.split("M").length - 1).toBeGreaterThanOrEqual(2);
    }

    const isolated = engine.plan_route({
      start: pid(0),
      end: pid(5),
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [
        { from: pid(0), to: pid(5) },
        { from: pid(0), to: pid(11) },
        { from: pid(0), to: pid(16) },
      ],
    });
    expect(isolated).toEqual({ tag: "err", error: "unreachable" });

    const hits = find_overlapping_roads(0 as road_id, 747, 250, polylines);
    expect(hits.length).toBeGreaterThan(1);

    const sample_poly = polylines[0]!.points;
    expect(build_one_way_arrow_path(sample_poly, false)).not.toBe(
      build_one_way_arrow_path(sample_poly, true),
    );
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
      end: pid(5),
      waypoints: [],
      travel_mode: "walk",
      preference: "shortest_distance",
      waypoint_order: "fixed",
      closures: [],
    });
    expect(next.tag === "ok" && next.value.segments.length === 1).toBe(true);

    const bad_json = new TextEncoder().encode('{"places":[{"name":"A"}],"roads":[{"from":0,"to":0,"distance_cm":1000,"main":true}]}');
    await expect(create_navigation_engine_from_bytes(wasm_bytes, bad_json)).rejects.toThrow("invalid_topology");
  });
});
