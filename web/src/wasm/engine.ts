import type { campus_geometry_data, place_geometry, point_2d } from "../domain/geometry";
import {
  max_waypoint_count,
  type campus_catalog,
  type centimeters,
  type minutes,
  type place_id,
  type place_info,
  type plan_outcome,
  type plan_request,
  type planned_route,
  type road_id,
  type seconds,
} from "../domain/types";
import {
  decode_map_load_result,
  decode_plan_result,
  encode_plan_request,
  expected_wasm_abi_version,
  write_utf8_bytes,
} from "./codec";

type nav_wasm_exports = {
  readonly memory: WebAssembly.Memory;
  readonly nav_wasm_init: () => number;
  readonly nav_wasm_map_buffer_ptr: () => number;
  readonly nav_wasm_map_buffer_cap: () => number;
  readonly nav_wasm_load_map: (byte_len: number) => number;
  readonly nav_wasm_plan_request_ptr: () => number;
  readonly nav_wasm_plan_execute: () => number;
};

type raw_campus_json = {
  readonly places: readonly { readonly name: string; readonly stop_minutes?: number; readonly junction?: boolean; readonly shape?: string; readonly anchor: point_2d }[];
  readonly areas?: readonly { readonly name: string; readonly stop_minutes?: number; readonly shape: string; readonly anchor: point_2d; readonly entrances: readonly number[] }[];
  readonly roads: readonly { readonly from: number; readonly to: number; readonly distance_cm: number; readonly main: boolean; readonly stairs?: boolean; readonly delay?: number; readonly points: readonly point_2d[] }[];
};

export type navigation_engine = {
  readonly catalog: campus_catalog;
  readonly geometry: campus_geometry_data;
  readonly find_place: (raw_name: string) => place_id | null;
  readonly plan_route: (request: plan_request) => plan_outcome;
};

const utf8_decoder = new TextDecoder("utf-8");

function parse_frontend_map(bytes: Uint8Array, expected_places: number, expected_roads: number) {
  const raw = JSON.parse(utf8_decoder.decode(bytes)) as raw_campus_json;
  if (raw.places.length !== expected_places || raw.roads.length !== expected_roads) {
    throw new Error("校园地图数据数量与 WASM 校验结果不一致");
  }
  const places: place_info[] = raw.places.map((p, i) => ({
    id: i as place_id,
    name: p.name,
    stop_minutes: (p.stop_minutes ?? 0) as minutes,
    is_junction: Boolean(p.junction),
    entrances: [i as place_id],
  }));
  const place_geoms: place_geometry[] = raw.places.map((p) => ({ shape: p.shape ?? "", anchor: p.anchor }));

  for (const area of raw.areas ?? []) {
    places.push({
      id: places.length as place_id,
      name: area.name,
      stop_minutes: (area.stop_minutes ?? 0) as minutes,
      is_junction: false,
      entrances: area.entrances.map((e) => e as place_id),
    });
    place_geoms.push({ shape: area.shape, anchor: area.anchor });
  }

  return {
    catalog: {
      places,
      roads: raw.roads.map((r, i) => ({
        id: i as road_id,
        from: r.from as place_id,
        to: r.to as place_id,
        distance: r.distance_cm as centimeters,
        road_class: r.main ? ("main_avenue" as const) : ("minor_path" as const),
        surface: r.stairs ? ("stairs" as const) : ("level" as const),
        fixed_delay: (r.delay ?? 0) as seconds,
      })),
    },
    geometry: { places: place_geoms, roads: raw.roads.map((r) => r.points) } as campus_geometry_data,
  };
}

function plan_route_with_areas(
  catalog: campus_catalog,
  req: plan_request,
  run_wasm: (raw_req: plan_request) => plan_outcome,
): plan_outcome {
  const start_p = catalog.places[req.start];
  const end_p = catalog.places[req.end];
  if (!start_p || !end_p) return { tag: "err", error: "invalid_input" };
  if (req.waypoints.length > max_waypoint_count) return { tag: "err", error: "too_many_waypoints" };

  const wp_places: place_info[] = [];
  const seen = new Set<place_id>();
  for (const wp of req.waypoints) {
    const info = catalog.places[wp];
    if (!info) return { tag: "err", error: "invalid_input" };
    if (wp === req.start || wp === req.end) return { tag: "err", error: "waypoint_matches_endpoint" };
    if (seen.has(wp)) return { tag: "err", error: "duplicate_waypoint" };
    seen.add(wp);
    wp_places.push(info);
  }

  if (start_p.entrances.length === 1 && end_p.entrances.length === 1 && wp_places.every((w) => w.entrances.length === 1)) {
    return run_wasm({ ...req, start: start_p.entrances[0]!, end: end_p.entrances[0]!, waypoints: wp_places.map((w) => w.entrances[0]!) });
  }
  if (req.start === req.end && wp_places.length === 0) {
    return { tag: "ok", value: { total_distance: 0 as centimeters, travel_time: 0 as seconds, waypoint_stop_time: 0 as minutes, ordered_waypoints: [], segments: [] } };
  }

  const slots = [start_p.entrances, ...wp_places.map((w) => w.entrances), end_p.entrances];
  const extra_stop = wp_places.reduce((sum, w) => sum + (w.entrances.length > 1 ? w.stop_minutes : 0), 0);
  const picked: place_id[] = new Array(slots.length);
  let best: planned_route | null = null;

  const search = (depth: number): void => {
    if (depth === slots.length) {
      const s = picked[0]!, e = picked[slots.length - 1]!, wps = picked.slice(1, -1);
      const wp_map = new Map<place_id, place_id>();
      for (let i = 0; i < wps.length; ++i) {
        if (wps[i] === s || wps[i] === e || wp_map.has(wps[i]!)) return;
        wp_map.set(wps[i]!, req.waypoints[i]!);
      }
      const res = run_wasm({ ...req, start: s, end: e, waypoints: wps });
      if (res.tag !== "ok") return;
      const mapped: planned_route = {
        ...res.value,
        waypoint_stop_time: (res.value.waypoint_stop_time + extra_stop) as minutes,
        ordered_waypoints: res.value.ordered_waypoints.map((n) => wp_map.get(n) ?? n),
      };
      if (!best || mapped.total_distance < best.total_distance || (mapped.total_distance === best.total_distance && mapped.travel_time < best.travel_time)) {
        best = mapped;
      }
      return;
    }
    for (const c of slots[depth]!) { picked[depth] = c; search(depth + 1); }
  };

  search(0);
  return best ? { tag: "ok", value: best } : { tag: "err", error: "unreachable" };
}

export async function create_navigation_engine_from_bytes(wasm_bytes: BufferSource, map_bytes: Uint8Array): Promise<navigation_engine> {
  const { instance } = await WebAssembly.instantiate(wasm_bytes, {});
  const ex = instance.exports as unknown as nav_wasm_exports;
  if (ex.nav_wasm_init() !== expected_wasm_abi_version) throw new Error("WASM ABI 版本不匹配");
  if (!write_utf8_bytes(ex.memory, ex.nav_wasm_map_buffer_ptr(), ex.nav_wasm_map_buffer_cap(), map_bytes)) {
    throw new Error("校园地图 JSON 超过 WASM 缓冲区上限");
  }
  const loaded = decode_map_load_result(ex.memory, ex.nav_wasm_load_map(map_bytes.byteLength));
  if (loaded.tag === "err") throw new Error(`WASM 解析校园地图失败：${loaded.error}`);

  const { catalog, geometry } = parse_frontend_map(map_bytes, loaded.value.place_count, loaded.value.road_count);
  const req_ptr = ex.nav_wasm_plan_request_ptr();
  return {
    catalog,
    geometry,
    find_place(raw_name: string) {
      const name = raw_name.trim();
      return name ? (catalog.places.find((p) => !p.is_junction && p.name === name)?.id ?? null) : null;
    },
    plan_route(request: plan_request) {
      return plan_route_with_areas(catalog, request, (raw_req) => {
        encode_plan_request(ex.memory, req_ptr, raw_req);
        return decode_plan_result(ex.memory, ex.nav_wasm_plan_execute());
      });
    },
  };
}

export async function load_navigation_engine_from_url(
  wasm_url = "/wasm/campus_nav.wasm",
  map_url = "/assets/campus.json",
): Promise<navigation_engine> {
  const [w, m] = await Promise.all([fetch(wasm_url), fetch(map_url)]);
  if (!w.ok || !m.ok) throw new Error("无法加载导航模块或校园地图数据");
  return create_navigation_engine_from_bytes(await w.arrayBuffer(), new Uint8Array(await m.arrayBuffer()));
}
