import type { campus_geometry_data, place_geometry, point_2d } from "../domain/geometry";
import type {
  campus_catalog,
  centimeters,
  minutes,
  place_id,
  place_info,
  plan_outcome,
  plan_request,
  road_id,
  road_info,
  seconds,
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
    readonly shape: string;
    readonly anchor: point_2d;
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
  }));
  const roads: road_info[] = raw.roads.map((r, i) => ({
    id: i as road_id,
    from: r.from as place_id,
    to: r.to as place_id,
    distance: r.distance_cm as centimeters,
    road_class: r.main ? "main_avenue" : "minor_path",
    surface: r.stairs ? "stairs" : "level",
    fixed_delay: (r.delay ?? 0) as seconds,
  }));
  const place_geoms: place_geometry[] = raw.places.map((p) => ({
    shape: p.shape,
    anchor: p.anchor,
  }));
  const road_points: readonly point_2d[][] = raw.roads.map((r) => r.points as point_2d[]);

  return {
    catalog: { places, roads },
    geometry: { places: place_geoms, roads: road_points },
  };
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
      return catalog.places.find((place) => place.name === trimmed)?.id ?? null;
    },
    plan_route(request: plan_request): plan_outcome {
      encode_plan_request(exports.memory, plan_req_ptr, request);
      return decode_plan_result(exports.memory, exports.nav_wasm_plan_execute());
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
