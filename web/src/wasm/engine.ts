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
  type road_info,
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
  readonly places: readonly {
    readonly name: string;
    readonly stop_minutes?: number;
    readonly junction?: boolean;
    readonly shape?: string;
    readonly anchor: point_2d;
  }[];
  readonly areas?: readonly {
    readonly name: string;
    readonly stop_minutes?: number;
    readonly shape: string;
    readonly anchor: point_2d;
    readonly entrances: readonly number[];
  }[];
  readonly roads: readonly {
    readonly from: number;
    readonly to: number;
    readonly distance_cm: number;
    readonly main: boolean;
    readonly stairs?: boolean;
    readonly delay?: number;
    readonly points: readonly point_2d[];
  }[];
};

export type navigation_engine = {
  readonly catalog: campus_catalog;
  readonly geometry: campus_geometry_data;
  readonly find_place: (raw_name: string) => place_id | null;
  readonly plan_route: (request: plan_request) => plan_outcome;
};

const utf8_decoder = new TextDecoder("utf-8");

function parse_frontend_map(
  map_json_bytes: Uint8Array,
  expected_places: number,
  expected_roads: number,
): { readonly catalog: campus_catalog; readonly geometry: campus_geometry_data } {
  const raw = JSON.parse(utf8_decoder.decode(map_json_bytes)) as raw_campus_json;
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
  const place_geoms: place_geometry[] = raw.places.map((p) => ({
    shape: p.shape ?? "",
    anchor: p.anchor,
  }));

  for (const area of raw.areas ?? []) {
    const area_id = places.length as place_id;
    places.push({
      id: area_id,
      name: area.name,
      stop_minutes: (area.stop_minutes ?? 0) as minutes,
      is_junction: false,
      entrances: area.entrances.map((e) => e as place_id),
    });
    place_geoms.push({
      shape: area.shape,
      anchor: area.anchor,
    });
  }

  const roads: road_info[] = raw.roads.map((r, i) => ({
    id: i as road_id,
    from: r.from as place_id,
    to: r.to as place_id,
    distance: r.distance_cm as centimeters,
    road_class: r.main ? "main_avenue" : "minor_path",
    surface: r.stairs ? "stairs" : "level",
    fixed_delay: (r.delay ?? 0) as seconds,
  }));
  const road_points: readonly point_2d[][] = raw.roads.map((r) => r.points as point_2d[]);

  return {
    catalog: { places, roads },
    geometry: { places: place_geoms, roads: road_points },
  };
}

function is_better_route(candidate: planned_route, best: planned_route): boolean {
  if (candidate.total_distance !== best.total_distance) {
    return candidate.total_distance < best.total_distance;
  }
  return candidate.travel_time < best.travel_time;
}

/**
 * 在前端展开多入口大场地（图书馆、体育场）的候选出入口，复用未改动的 WASM 寻路核心求全局最优解。
 */
function plan_route_with_areas(
  catalog: campus_catalog,
  request: plan_request,
  execute_wasm: (raw_req: plan_request) => plan_outcome,
): plan_outcome {
  const start_place = catalog.places[request.start];
  const end_place = catalog.places[request.end];
  if (start_place === undefined || end_place === undefined) {
    return { tag: "err", error: "invalid_input" };
  }
  if (request.waypoints.length > max_waypoint_count) {
    return { tag: "err", error: "too_many_waypoints" };
  }

  const wp_places: place_info[] = [];
  const seen_wps = new Set<place_id>();
  for (const wp of request.waypoints) {
    const info = catalog.places[wp];
    if (info === undefined) return { tag: "err", error: "invalid_input" };
    if (wp === request.start || wp === request.end) {
      return { tag: "err", error: "waypoint_matches_endpoint" };
    }
    if (seen_wps.has(wp)) return { tag: "err", error: "duplicate_waypoint" };
    seen_wps.add(wp);
    wp_places.push(info);
  }

  const all_single =
    start_place.entrances.length === 1 &&
    end_place.entrances.length === 1 &&
    wp_places.every((wp) => wp.entrances.length === 1);
  if (all_single) {
    return execute_wasm({
      ...request,
      start: start_place.entrances[0]!,
      end: end_place.entrances[0]!,
      waypoints: wp_places.map((wp) => wp.entrances[0]!),
    });
  }

  if (request.start === request.end && wp_places.length === 0) {
    return {
      tag: "ok",
      value: {
        total_distance: 0 as centimeters,
        travel_time: 0 as seconds,
        waypoint_stop_time: 0 as minutes,
        ordered_waypoints: [],
        segments: [],
      },
    };
  }

  const slots: readonly (readonly place_id[])[] = [
    start_place.entrances,
    ...wp_places.map((wp) => wp.entrances),
    end_place.entrances,
  ];
  const extra_stop_minutes = wp_places.reduce(
    (sum, wp) => sum + (wp.entrances.length > 1 ? wp.stop_minutes : 0),
    0,
  );
  const picked: place_id[] = new Array(slots.length);
  let best_route: planned_route | null = null;

  const search = (depth: number): void => {
    if (depth === slots.length) {
      const s_node = picked[0]!;
      const e_node = picked[slots.length - 1]!;
      const wp_nodes = picked.slice(1, -1);

      // 防止入口组合偶然撞点（与起终点重合或途经点重复）导致 WASM 误判参数错误。
      const wp_to_place = new Map<place_id, place_id>();
      for (let i = 0; i < wp_nodes.length; ++i) {
        const node = wp_nodes[i]!;
        if (node === s_node || node === e_node || wp_to_place.has(node)) return;
        wp_to_place.set(node, request.waypoints[i]!);
      }

      const res = execute_wasm({
        ...request,
        start: s_node,
        end: e_node,
        waypoints: wp_nodes,
      });
      if (res.tag !== "ok") return;

      const mapped: planned_route = {
        ...res.value,
        waypoint_stop_time: (res.value.waypoint_stop_time + extra_stop_minutes) as minutes,
        ordered_waypoints: res.value.ordered_waypoints.map((node) => wp_to_place.get(node) ?? node),
      };
      if (best_route === null || is_better_route(mapped, best_route)) {
        best_route = mapped;
      }
      return;
    }

    for (const candidate of slots[depth]!) {
      picked[depth] = candidate;
      search(depth + 1);
    }
  };

  search(0);
  return best_route !== null ? { tag: "ok", value: best_route } : { tag: "err", error: "unreachable" };
}

/**
 * 检查 ABI 版本，把校园 JSON 交给 WASM 解析，再封装成前端用的导航引擎。
 *
 * # Arguments
 * - `instance`: 实例化好的 `WebAssembly.Instance`。
 * - `map_json_bytes`: `campus.json` 的 UTF-8 原始字节。
 *
 * # Returns
 * 封装好的 `navigation_engine` 实例。
 */
function bind_wasm_instance(
  instance: WebAssembly.Instance,
  map_json_bytes: Uint8Array,
): navigation_engine {
  const exports = instance.exports as unknown as nav_wasm_exports;
  const abi_version = exports.nav_wasm_init();
  if (abi_version !== expected_wasm_abi_version) {
    throw new Error(`WASM ABI 版本不匹配：期望 ${expected_wasm_abi_version}，实际 ${abi_version}`);
  }

  const map_buf_ptr = exports.nav_wasm_map_buffer_ptr();
  const map_buf_cap = exports.nav_wasm_map_buffer_cap();
  if (!write_utf8_bytes(exports.memory, map_buf_ptr, map_buf_cap, map_json_bytes)) {
    throw new Error(`校园地图 JSON 超过 WASM 缓冲区上限（${map_buf_cap} 字节）`);
  }

  const loaded = decode_map_load_result(exports.memory, exports.nav_wasm_load_map(map_json_bytes.byteLength));
  if (loaded.tag === "err") {
    throw new Error(`WASM 解析校园地图失败：${loaded.error}`);
  }

  const { catalog, geometry } = parse_frontend_map(
    map_json_bytes,
    loaded.value.place_count,
    loaded.value.road_count,
  );
  const plan_req_ptr = exports.nav_wasm_plan_request_ptr();

  return {
    catalog,
    geometry,
    find_place(raw_name: string): place_id | null {
      const trimmed = raw_name.trim();
      if (trimmed.length === 0) return null;
      return catalog.places.find((place) => !place.is_junction && place.name === trimmed)?.id ?? null;
    },
    plan_route(request: plan_request): plan_outcome {
      return plan_route_with_areas(catalog, request, (raw_req) => {
        encode_plan_request(exports.memory, plan_req_ptr, raw_req);
        return decode_plan_result(exports.memory, exports.nav_wasm_plan_execute());
      });
    },
  };
}

export async function create_navigation_engine_from_bytes(
  wasm_bytes: BufferSource,
  map_json_bytes: Uint8Array,
): Promise<navigation_engine> {
  const { instance } = await WebAssembly.instantiate(wasm_bytes, {});
  return bind_wasm_instance(instance, map_json_bytes);
}

export async function load_navigation_engine_from_url(
  wasm_url: string = "/wasm/campus_nav.wasm",
  map_url: string = "/assets/campus.json",
): Promise<navigation_engine> {
  const [wasm_res, map_res] = await Promise.all([fetch(wasm_url), fetch(map_url)]);
  if (!wasm_res.ok) {
    throw new Error(`无法加载导航 WASM 模块（HTTP ${wasm_res.status}）：${wasm_url}`);
  }
  if (!map_res.ok) {
    throw new Error(`无法加载校园地图数据（HTTP ${map_res.status}）：${map_url}`);
  }
  const [wasm_buf, map_buf] = await Promise.all([wasm_res.arrayBuffer(), map_res.arrayBuffer()]);
  return create_navigation_engine_from_bytes(wasm_buf, new Uint8Array(map_buf));
}
