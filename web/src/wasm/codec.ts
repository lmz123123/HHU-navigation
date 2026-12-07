import {
  type centimeters,
  type expected,
  type minutes,
  type place_id,
  type plan_failure,
  type plan_outcome,
  type plan_request,
  type planned_route,
  type road_class,
  type road_id,
  type road_info,
  type road_surface,
  type route_preference,
  type route_segment,
  type seconds,
  type travel_mode,
  type waypoint_order,
} from "../domain/types";

export const expected_wasm_abi_version = 11;
export type map_load_error = "invalid_input" | "invalid_topology";
export type map_summary = { readonly place_count: number; readonly road_count: number };
export type wasm_catalog_input = {
  readonly library_nodes: readonly place_id[];
  readonly place_stops: readonly minutes[];
  readonly roads: readonly road_info[];
};

const mode_code: Record<travel_mode, number> = { walk: 0, bike: 1 };
const pref_code: Record<route_preference, number> = { shortest_distance: 0, accessible_smooth: 1 };
const order_code: Record<waypoint_order, number> = { fixed: 0, optimal: 1 };
const road_class_code: Record<road_class, number> = { minor_path: 0, main_avenue: 1 };
const road_surface_code: Record<road_surface, number> = { level: 0, stairs: 1 };
const load_errors: readonly map_load_error[] = ["invalid_input", "invalid_topology"];
const plan_errors: readonly plan_failure[] = [
  "unreachable",
  "invalid_input",
  "too_many_waypoints",
  "duplicate_waypoint",
  "waypoint_matches_endpoint",
];

export function decode_expected<t, e>(
  memory: WebAssembly.Memory,
  ptr: number,
  decode_ok: (p: number) => t,
  decode_err: (p: number) => e,
): expected<t, e> {
  const tag = new Uint32Array(memory.buffer, ptr, 1)[0]!;
  return tag === 0 ? { tag: "ok", value: decode_ok(ptr + 4) } : { tag: "err", error: decode_err(ptr + 4) };
}

export function encode_campus_catalog(
  memory: WebAssembly.Memory,
  alloc_buf: (word_count: number) => number,
  input: wasm_catalog_input,
): number {
  const words = 3 + input.place_stops.length + input.library_nodes.length + input.roads.length * 6;
  const ptr = alloc_buf(words);
  const w = new Uint32Array(memory.buffer, ptr, words);
  let i = 0;
  w[i++] = input.place_stops.length;
  w[i++] = input.roads.length;
  w[i++] = input.library_nodes.length;
  for (const s of input.place_stops) w[i++] = s;
  for (const id of input.library_nodes) w[i++] = id;
  for (const r of input.roads) {
    w[i++] = r.from;
    w[i++] = r.to;
    w[i++] = r.distance;
    w[i++] = road_class_code[r.road_class];
    w[i++] = road_surface_code[r.surface];
    w[i++] = r.fixed_delay;
  }
  return words;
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

export function encode_plan_request(
  memory: WebAssembly.Memory,
  alloc_buf: (word_count: number) => number,
  req: plan_request,
): number {
  const words = 7 + req.waypoints.length + req.closures.length * 2;
  const ptr = alloc_buf(words);
  const w = new Uint32Array(memory.buffer, ptr, words);
  let i = 0;
  w[i++] = req.start;
  w[i++] = req.end;
  w[i++] = mode_code[req.travel_mode];
  w[i++] = pref_code[req.preference];
  w[i++] = order_code[req.waypoint_order];
  w[i++] = req.waypoints.length;
  w[i++] = req.closures.length;
  for (const wp of req.waypoints) w[i++] = wp;
  for (const e of req.closures) {
    w[i++] = e.from;
    w[i++] = e.to;
  }
  return words;
}

export function decode_plan_result(memory: WebAssembly.Memory, ptr: number): plan_outcome {
  return decode_expected(
    memory,
    ptr,
    (p): planned_route => {
      const h = new Uint32Array(memory.buffer, p, 5);
      const wp_count = h[3]!;
      const seg_count = h[4]!;
      const wp_view = new Uint32Array(memory.buffer, p + 20, wp_count);
      const ordered_waypoints = Array.from(wp_view, (id) => id as place_id);
      const s = new Uint32Array(memory.buffer, p + 20 + wp_count * 4, seg_count * 5);
      const segments: route_segment[] = Array.from({ length: seg_count }, (_, i) => ({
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
