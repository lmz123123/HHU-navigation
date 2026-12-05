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

export function has_closure(
  closures: readonly directed_edge[],
  from: place_id,
  to: place_id,
): boolean {
  return closures.some((edge) => edge.from === from && edge.to === to);
}

function edge_order(a: directed_edge, b: directed_edge): number {
  return a.from !== b.from ? a.from - b.from : a.to - b.to;
}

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

export type state_transition = {
  readonly state: navigation_state;
  readonly warning: string | null;
};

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

export function create_initial_state(default_road_id: road_id): navigation_state {
  return {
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
  };
}

/**
 * 检查新加进来的途经点是否超过上限或和起终点撞了（移除已有项不受影响）。
 *
 * # Arguments
 * - `state`: 当前状态。
 * - `next_waypoints`: 更新后的途经点列表。
 *
 * # Returns
 * 不合法返回提示文案，合法返回 `null`。
 */
function check_added_waypoints(
  state: navigation_state,
  next_waypoints: readonly place_id[],
): string | null {
  if (next_waypoints.length > max_waypoint_count) {
    return `最多可添加 ${max_waypoint_count} 个途经点。`;
  }
  const existing = new Set(state.waypoints);
  for (const id of next_waypoints) {
    if (!existing.has(id) && (id === state.start || id === state.end)) {
      return "起点和终点不能作为途经点。";
    }
  }
  return null;
}

/**
 * 根据用户操作算出下一个导航状态，以及需要弹出的提示文案。
 *
 * # Arguments
 * - `state`: 当前状态。
 * - `action`: 用户操作。
 *
 * # Returns
 * 新状态和可选的 `warning`。
 */
export function reduce_navigation_state(
  state: navigation_state,
  action: navigation_action,
): state_transition {
  switch (action.type) {
    case "set_pick_target":
      return { state: { ...state, pick_target: action.target }, warning: null };
    case "set_start":
      return { state: { ...state, start: action.place }, warning: null };
    case "set_end":
      return { state: { ...state, end: action.place }, warning: null };
    case "swap_endpoints":
      return { state: { ...state, start: state.end, end: state.start }, warning: null };
    case "set_travel_mode":
      return { state: { ...state, travel_mode: action.travel_mode }, warning: null };
    case "set_preference":
      return { state: { ...state, preference: action.preference }, warning: null };
    case "set_waypoint_order":
      return { state: { ...state, waypoint_order: action.waypoint_order }, warning: null };
    case "activate_query":
      return { state: { ...state, query_active: true }, warning: null };
    case "reset_query":
      return { state: { ...state, start: null, end: null, pick_target: "start", query_active: false }, warning: null };

    case "pick_place_on_map": {
      if (state.pick_target === "start") {
        const next_target: pick_target = state.end === null ? "end" : "start";
        return { state: { ...state, start: action.place, pick_target: next_target }, warning: null };
      }
      if (state.pick_target === "end") {
        return { state: { ...state, end: action.place }, warning: null };
      }
      if (state.waypoints.includes(action.place)) {
        return { state, warning: "这个地点已经是途经点。" };
      }
      const next_waypoints = [...state.waypoints, action.place];
      const warning = check_added_waypoints(state, next_waypoints);
      return warning !== null
        ? { state, warning }
        : { state: { ...state, waypoints: next_waypoints }, warning: null };
    }

    case "set_waypoints": {
      const deduped = Array.from(new Set(action.waypoints));
      const warning = check_added_waypoints(state, deduped);
      return warning !== null
        ? { state, warning }
        : { state: { ...state, waypoints: deduped }, warning: null };
    }

    case "select_road": {
      if (action.toggle_highlight && state.selected_road === action.road_id && state.highlight_selected_road) {
        return { state: { ...state, highlight_selected_road: false }, warning: null };
      }
      const changed = state.selected_road !== action.road_id;
      return {
        state: {
          ...state,
          selected_road: action.road_id,
          highlight_selected_road: true,
          closure_direction: changed ? "both" : state.closure_direction,
          road_feedback: changed ? "" : state.road_feedback,
        },
        warning: null,
      };
    }

    case "set_closure_direction":
      return { state: { ...state, closure_direction: action.direction }, warning: null };

    case "apply_road_closure": {
      const forward: directed_edge = { from: action.road.from, to: action.road.to };
      const reverse: directed_edge = { from: action.road.to, to: action.road.from };
      let targets: readonly directed_edge[];
      if (state.closure_direction === "both") {
        targets = [forward, reverse];
      } else if (state.closure_direction === "forward") {
        targets = [forward];
      } else {
        targets = [reverse];
      }

      let next_closures = state.closures.filter(
        (existing) => !targets.some((t) => t.from === existing.from && t.to === existing.to),
      );
      if (action.close) {
        next_closures = [...next_closures, ...targets].sort(edge_order);
      }
      return {
        state: {
          ...state,
          closures: next_closures,
          road_feedback: action.close ? "已封闭所选方向。" : "所选方向已恢复通行。",
        },
        warning: null,
      };
    }

    case "remove_closure_edge": {
      const next_closures = state.closures.filter(
        (existing) => !(existing.from === action.edge.from && existing.to === action.edge.to),
      );
      return {
        state: { ...state, closures: next_closures, road_feedback: "已恢复该方向通行。" },
        warning: null,
      };
    }

    case "reopen_all_roads":
      return {
        state: { ...state, closures: [], road_feedback: "所有道路已恢复通行。" },
        warning: null,
      };
  }
}
