import type { campus_catalog, centimeters, directed_edge, minutes, place_id, plan_failure, road_info, seconds } from "./types";

const failure_messages: Record<plan_failure, string> = {
  unreachable: "当前条件下路线不可达，请检查出行方式、途经点和封路方向。",
  waypoint_matches_endpoint: "起点或终点也是途经点，请移除重复的途经点或更换起终点。",
  duplicate_waypoint: "途经点包含重复地点，请检查后重试。",
  too_many_waypoints: "最多可添加 5 个途经点。",
  invalid_input: "请检查地点、途经点和封路方向。",
};

export const format_distance = (cm: centimeters): string => `${Number((cm / 100).toFixed(2))} 米`;

export const place_name_of = (catalog: campus_catalog, id: place_id): string => catalog.places[id]!.name;

export function format_duration(total_seconds: seconds): string {
  const h = Math.floor(total_seconds / 3600);
  const m = Math.floor((total_seconds % 3600) / 60);
  const s = total_seconds % 60;
  return [h > 0 ? `${h} 小时` : "", m > 0 ? `${m} 分` : "", s > 0 ? `${s} 秒` : ""].filter(Boolean).join(" ") || "0 秒";
}

export const total_trip_seconds = (travel: seconds, stop: minutes): seconds => (travel + stop * 60) as seconds;

export const format_road_label = (road: road_info, catalog: campus_catalog): string =>
  `${place_name_of(catalog, road.from)} ↔ ${place_name_of(catalog, road.to)}`;

export function format_road_spec(road: road_info, include_bike_ban: boolean): string {
  const kind = road.road_class === "main_avenue" ? "大路" : include_bike_ban ? "小路 · 禁止骑行" : "小路";
  return road.surface === "stairs" ? `${kind} · 有台阶` : kind;
}

export const format_closure_edge = (edge: directed_edge, catalog: campus_catalog): string =>
  `${place_name_of(catalog, edge.from)} → ${place_name_of(catalog, edge.to)}`;

export const format_plan_failure = (error: plan_failure): string => failure_messages[error];
