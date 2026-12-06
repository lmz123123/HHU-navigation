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
export type map_load_error = "invalid_json" | "missing_field" | "capacity_exceeded" | "invalid_topology";
export type map_summary = { readonly place_count: number; readonly road_count: number };

const max_place_count = 128;
const words_per_place = max_place_count / 32;
const mode_code: Record<travel_mode, number> = { walk: 0, bike: 1 };
const pref_code: Record<route_preference, number> = { shortest_distance: 0, accessible_smooth: 1 };
const order_code: Record<waypoint_order, number> = { fixed: 0, optimal: 1 };
const load_errors: readonly map_load_error[] = ["invalid_json", "missing_field", "capacity_exceeded", "invalid_topology"];
const plan_errors: readonly plan_failure[] = ["unreachable", "invalid_input", "too_many_waypoints", "duplicate_waypoint", "waypoint_matches_endpoint"];

const closures_base = 6 + max_waypoint_count;
const route_segs_base = 5 + max_waypoint_count;

export function decode_expected<t, e>(
  memory: WebAssembly.Memory,
  ptr: number,
  decode_ok: (p: number) => t,
  decode_err: (p: number) => e,
): expected<t, e> {
  const tag = new Uint32Array(memory.buffer, ptr, 1)[0]!;
  return tag === 0 ? { tag: "ok", value: decode_ok(ptr + 4) } : { tag: "err", error: decode_err(ptr + 4) };
}

export function write_utf8_bytes(memory: WebAssembly.Memory, ptr: number, cap: number, bytes: Uint8Array): boolean {
  if (bytes.byteLength > cap) return false;
  new Uint8Array(memory.buffer, ptr, bytes.byteLength).set(bytes);
  return true;
}

export function decode_map_load_result(memory: WebAssembly.Memory, ptr: number): expected<map_summary, map_load_error> {
  return decode_expected(
    memory,
    ptr,
    (p) => {
      const w = new Uint32Array(memory.buffer, p, 2);
      return { place_count: w[0]!, road_count: w[1]! };
    },
    (p) => load_errors[new Uint32Array(memory.buffer, p, 1)[0]!]!,
  );
}

export function encode_plan_request(memory: WebAssembly.Memory, ptr: number, req: plan_request): void {
  const w = new Uint32Array(memory.buffer, ptr, closures_base + max_place_count * words_per_place);
  w.fill(0);
  w[0] = req.start;
  w[1] = req.end;
  w[2] = mode_code[req.travel_mode];
  w[3] = pref_code[req.preference];
  w[4] = order_code[req.waypoint_order];
  w[5] = req.waypoints.length;
  for (let i = 0; i < Math.min(req.waypoints.length, max_waypoint_count); ++i) w[6 + i] = req.waypoints[i]!;
  for (const e of req.closures) {
    const slot = closures_base + e.from * words_per_place + (e.to >>> 5);
    w[slot] = (w[slot]! | (1 << (e.to & 31))) >>> 0;
  }
}

export function decode_plan_result(memory: WebAssembly.Memory, ptr: number): plan_outcome {
  return decode_expected(
    memory,
    ptr,
    (p): planned_route => {
      const h = new Uint32Array(memory.buffer, p, route_segs_base);
      const ordered_waypoints = Array.from({ length: h[3]! }, (_, i) => h[4 + i]! as place_id);
      const count = h[4 + max_waypoint_count]!;
      const s = new Uint32Array(memory.buffer, p + route_segs_base * 4, count * 5);
      const segments: route_segment[] = Array.from({ length: count }, (_, i) => ({
        from: s[i * 5]! as place_id,
        to: s[i * 5 + 1]! as place_id,
        road: s[i * 5 + 2]! as road_id,
        distance: s[i * 5 + 3]! as centimeters,
        travel_time: s[i * 5 + 4]! as seconds,
      }));
      return {
        total_distance: h[0]! as centimeters,
        travel_time: h[1]! as seconds,
        waypoint_stop_time: h[2]! as minutes,
        ordered_waypoints,
        segments,
      };
    },
    (p) => plan_errors[new Uint32Array(memory.buffer, p, 1)[0]!]!,
  );
}
