import {
  max_waypoint_count,
  type closure_direction,
  type directed_edge,
  type pick_target,
  type place_id,
  type road_id,
  type road_info,
  type route_preference,
  type travel_mode,
  type waypoint_order,
} from "./types";

export const has_closure = (closures: readonly directed_edge[], from: place_id, to: place_id): boolean =>
  closures.some((e) => e.from === from && e.to === to);

const edge_order = (a: directed_edge, b: directed_edge): number => (a.from !== b.from ? a.from - b.from : a.to - b.to);

export type navigation_state = {
  readonly start: place_id | null;
  readonly end: place_id | null;
  readonly waypoints: readonly place_id[];
  readonly pick_target: pick_target;
  readonly travel_mode: travel_mode;
  readonly preference: route_preference;
  readonly waypoint_order: waypoint_order;
  readonly closures: readonly directed_edge[];
  readonly selected_road: road_id;
  readonly highlight_selected_road: boolean;
  readonly closure_direction: closure_direction;
  readonly road_feedback: string;
  readonly query_active: boolean;
};

export type state_transition = { readonly state: navigation_state; readonly warning: string | null };

export type navigation_action =
  | { readonly type: "set_pick_target"; readonly target: pick_target }
  | { readonly type: "set_start"; readonly place: place_id | null }
  | { readonly type: "set_end"; readonly place: place_id | null }
  | { readonly type: "swap_endpoints" }
  | { readonly type: "pick_place_on_map"; readonly place: place_id }
  | { readonly type: "set_waypoints"; readonly waypoints: readonly place_id[] }
  | { readonly type: "set_travel_mode"; readonly travel_mode: travel_mode }
  | { readonly type: "set_preference"; readonly preference: route_preference }
  | { readonly type: "set_waypoint_order"; readonly waypoint_order: waypoint_order }
  | { readonly type: "activate_query" }
  | { readonly type: "reset_query" }
  | { readonly type: "select_road"; readonly road_id: road_id; readonly toggle_highlight: boolean }
  | { readonly type: "set_closure_direction"; readonly direction: closure_direction }
  | { readonly type: "apply_road_closure"; readonly road: road_info; readonly close: boolean }
  | { readonly type: "remove_closure_edge"; readonly edge: directed_edge }
  | { readonly type: "reopen_all_roads" };

export const create_initial_state = (default_road_id: road_id): navigation_state => ({
  start: null,
  end: null,
  waypoints: [],
  pick_target: "start",
  travel_mode: "walk",
  preference: "shortest_distance",
  waypoint_order: "fixed",
  closures: [],
  selected_road: default_road_id,
  highlight_selected_road: false,
  closure_direction: "both",
  road_feedback: "",
  query_active: false,
});

function check_added_waypoints(state: navigation_state, next_waypoints: readonly place_id[]): string | null {
  if (next_waypoints.length > max_waypoint_count) return `最多可添加 ${max_waypoint_count} 个途经点。`;
  const existing = new Set(state.waypoints);
  for (const id of next_waypoints) {
    if (!existing.has(id) && (id === state.start || id === state.end)) return "起点和终点不能作为途经点。";
  }
  return null;
}

const ok = (state: navigation_state): state_transition => ({ state, warning: null });

export function reduce_navigation_state(state: navigation_state, action: navigation_action): state_transition {
  switch (action.type) {
    case "set_pick_target": return ok({ ...state, pick_target: action.target });
    case "set_start": return ok({ ...state, start: action.place });
    case "set_end": return ok({ ...state, end: action.place });
    case "swap_endpoints": return ok({ ...state, start: state.end, end: state.start });
    case "set_travel_mode": return ok({ ...state, travel_mode: action.travel_mode });
    case "set_preference": return ok({ ...state, preference: action.preference });
    case "set_waypoint_order": return ok({ ...state, waypoint_order: action.waypoint_order });
    case "activate_query": return ok({ ...state, query_active: true });
    case "reset_query": return ok({ ...state, start: null, end: null, pick_target: "start", query_active: false });
    case "set_closure_direction": return ok({ ...state, closure_direction: action.direction });
    case "reopen_all_roads": return ok({ ...state, closures: [], road_feedback: "所有道路已恢复通行。" });

    case "pick_place_on_map": {
      if (state.pick_target === "start") {
        return ok({ ...state, start: action.place, pick_target: state.end === null ? "end" : "start" });
      }
      if (state.pick_target === "end") return ok({ ...state, end: action.place });
      if (state.waypoints.includes(action.place)) return { state, warning: "这个地点已经是途经点。" };
      const next = [...state.waypoints, action.place];
      const warning = check_added_waypoints(state, next);
      return warning ? { state, warning } : ok({ ...state, waypoints: next });
    }

    case "set_waypoints": {
      const deduped = Array.from(new Set(action.waypoints));
      const warning = check_added_waypoints(state, deduped);
      return warning ? { state, warning } : ok({ ...state, waypoints: deduped });
    }

    case "select_road": {
      if (action.toggle_highlight && state.selected_road === action.road_id && state.highlight_selected_road) {
        return ok({ ...state, highlight_selected_road: false });
      }
      const changed = state.selected_road !== action.road_id;
      return ok({
        ...state,
        selected_road: action.road_id,
        highlight_selected_road: true,
        closure_direction: changed ? "both" : state.closure_direction,
        road_feedback: changed ? "" : state.road_feedback,
      });
    }

    case "apply_road_closure": {
      const fwd: directed_edge = { from: action.road.from, to: action.road.to };
      const rev: directed_edge = { from: action.road.to, to: action.road.from };
      const targets = state.closure_direction === "both" ? [fwd, rev] : state.closure_direction === "forward" ? [fwd] : [rev];
      let next = state.closures.filter((e) => !targets.some((t) => t.from === e.from && t.to === e.to));
      if (action.close) next = [...next, ...targets].sort(edge_order);
      return ok({ ...state, closures: next, road_feedback: action.close ? "已封闭所选方向。" : "所选方向已恢复通行。" });
    }

    case "remove_closure_edge":
      return ok({
        ...state,
        closures: state.closures.filter((e) => !(e.from === action.edge.from && e.to === action.edge.to)),
        road_feedback: "已恢复该方向通行。",
      });
  }
}
