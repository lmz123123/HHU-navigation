import {
  max_waypoint_count,
  type centimeters,
  type expected,
  type minutes,
  type place_id,
  type plan_failure,
  type plan_outcome,
  type plan_request,
  type planned_route,
  type road_id,
  type route_preference,
  type route_segment,
  type seconds,
  type travel_mode,
  type waypoint_order,
} from "../domain/types";

export const expected_wasm_abi_version = 8;

export type map_load_error =
  | "invalid_json"
  | "missing_field"
  | "capacity_exceeded"
  | "invalid_topology";

export type map_summary = {
  readonly place_count: number;
  readonly road_count: number;
};

const max_place_count = 128;
const closure_words_per_place = max_place_count / 32;
const u32_bytes = 4;
const expected_ok_tag = 0;

const travel_mode_code: Record<travel_mode, number> = { walk: 0, bike: 1 };
const preference_code: Record<route_preference, number> = { shortest_distance: 0, accessible_smooth: 1 };
const waypoint_order_code: Record<waypoint_order, number> = { fixed: 0, optimal: 1 };
const map_load_errors: readonly map_load_error[] = [
  "invalid_json",
  "missing_field",
  "capacity_exceeded",
  "invalid_topology",
];
const plan_failures: readonly plan_failure[] = [
  "unreachable",
  "invalid_input",
  "too_many_waypoints",
  "duplicate_waypoint",
  "waypoint_matches_endpoint",
];

const req_field = {
  start: 0,
  end: 1,
  travel_mode: 2,
  preference: 3,
  waypoint_order: 4,
  waypoint_count: 5,
  waypoints_base: 6,
  closures_base: 6 + max_waypoint_count,
} as const;
const route_field = {
  total_distance: 0,
  travel_time: 1,
  stop_time: 2,
  ordered_wp_count: 3,
  ordered_wp_base: 4,
  segment_count: 4 + max_waypoint_count,
  segments_base: 5 + max_waypoint_count,
} as const;
const seg_field = { from: 0, to: 1, road: 2, distance: 3, travel_time: 4, stride: 5 } as const;

/**
 * 解码 WASM 线性内存中的 C++ `expected<t, e>`（第 1 个 uint32 是 tag，0 表示成功，1 表示错误）。
 *
 * # Arguments
 * - `memory`: WASM 线性内存。
 * - `ptr`: `expected<t, e>` 结构体首地址。
 * - `decode_ok`: 成功分支负载解码器。
 * - `decode_err`: 失败分支负载解码器。
 *
 * # Returns
 * 对应的 TypeScript `expected<t, e>` 结果对象。
 */
export function decode_expected<t, e>(
  memory: WebAssembly.Memory,
  ptr: number,
  decode_ok: (payload_ptr: number) => t,
  decode_err: (payload_ptr: number) => e,
): expected<t, e> {
  const tag = new Uint32Array(memory.buffer, ptr, 1)[0]!;
  return tag === expected_ok_tag
    ? { tag: "ok", value: decode_ok(ptr + u32_bytes) }
    : { tag: "err", error: decode_err(ptr + u32_bytes) };
}

export function write_utf8_bytes(
  memory: WebAssembly.Memory,
  buffer_ptr: number,
  buffer_cap: number,
  bytes: Uint8Array,
): boolean {
  if (bytes.byteLength > buffer_cap) return false;
  new Uint8Array(memory.buffer, buffer_ptr, bytes.byteLength).set(bytes);
  return true;
}

export function decode_map_load_result(
  memory: WebAssembly.Memory,
  result_ptr: number,
): expected<map_summary, map_load_error> {
  return decode_expected(
    memory,
    result_ptr,
    (p) => {
      const w = new Uint32Array(memory.buffer, p, 2);
      return { place_count: w[0]!, road_count: w[1]! };
    },
    (p) => map_load_errors[new Uint32Array(memory.buffer, p, 1)[0]!]!,
  );
}

/**
 * 把路线规划请求（包括封路位矩阵）写进 WASM 的静态 `nav::plan_request` 结构体。
 *
 * # Arguments
 * - `memory`: WASM 线性内存。
 * - `request_ptr`: 请求结构体首地址。
 * - `request`: 路线规划请求。
 */
export function encode_plan_request(
  memory: WebAssembly.Memory,
  request_ptr: number,
  request: plan_request,
): void {
  const w = new Uint32Array(
    memory.buffer,
    request_ptr,
    req_field.closures_base + max_place_count * closure_words_per_place,
  );
  w.fill(0);
  w[req_field.start] = request.start;
  w[req_field.end] = request.end;
  w[req_field.travel_mode] = travel_mode_code[request.travel_mode];
  w[req_field.preference] = preference_code[request.preference];
  w[req_field.waypoint_order] = waypoint_order_code[request.waypoint_order];
  w[req_field.waypoint_count] = request.waypoints.length;

  const slots = Math.min(request.waypoints.length, max_waypoint_count);
  for (let i = 0; i < slots; ++i) {
    w[req_field.waypoints_base + i] = request.waypoints[i]!;
  }
  for (const edge of request.closures) {
    const slot = req_field.closures_base + edge.from * closure_words_per_place + (edge.to >>> 5);
    w[slot] = (w[slot]! | (1 << (edge.to & 31))) >>> 0;
  }
}

function decode_planned_route(memory: WebAssembly.Memory, route_ptr: number): planned_route {
  const h = new Uint32Array(memory.buffer, route_ptr, route_field.segments_base);
  const ordered_waypoints = Array.from(
    { length: h[route_field.ordered_wp_count]! },
    (_, i) => h[route_field.ordered_wp_base + i]! as place_id,
  );
  const seg_count = h[route_field.segment_count]!;
  const s = new Uint32Array(
    memory.buffer,
    route_ptr + route_field.segments_base * u32_bytes,
    seg_count * seg_field.stride,
  );
  const segments: route_segment[] = Array.from({ length: seg_count }, (_, i) => {
    const b = i * seg_field.stride;
    return {
      from: s[b + seg_field.from]! as place_id,
      to: s[b + seg_field.to]! as place_id,
      road: s[b + seg_field.road]! as road_id,
      distance: s[b + seg_field.distance]! as centimeters,
      travel_time: s[b + seg_field.travel_time]! as seconds,
    };
  });

  return {
    total_distance: h[route_field.total_distance]! as centimeters,
    travel_time: h[route_field.travel_time]! as seconds,
    waypoint_stop_time: h[route_field.stop_time]! as minutes,
    ordered_waypoints,
    segments,
  };
}

export function decode_plan_result(memory: WebAssembly.Memory, result_ptr: number): plan_outcome {
  return decode_expected(
    memory,
    result_ptr,
    (p) => decode_planned_route(memory, p),
    (p) => plan_failures[new Uint32Array(memory.buffer, p, 1)[0]!]!,
  );
}
