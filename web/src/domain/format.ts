import type {
  campus_catalog,
  centimeters,
  directed_edge,
  minutes,
  plan_failure,
  place_id,
  road_info,
  seconds,
} from "./types";

const centimeters_per_meter = 100;
const seconds_per_hour = 3600;
const seconds_per_minute = 60;

export function format_distance(distance_cm: centimeters): string {
  return `${Number((distance_cm / centimeters_per_meter).toFixed(2))} 米`;
}

export function place_name_of(catalog: campus_catalog, id: place_id): string {
  return catalog.places[id]!.name;
}

export function format_duration(total_seconds: seconds): string {
  const hours = Math.floor(total_seconds / seconds_per_hour);
  const mins = Math.floor((total_seconds % seconds_per_hour) / seconds_per_minute);
  const secs = total_seconds % seconds_per_minute;
  const parts = [
    hours > 0 ? `${hours} 小时` : "",
    mins > 0 ? `${mins} 分` : "",
    secs > 0 ? `${secs} 秒` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "0 秒";
}

export function total_trip_seconds(travel_time: seconds, stop_time: minutes): seconds {
  return (travel_time + stop_time * seconds_per_minute) as seconds;
}

export function format_road_label(road: road_info, catalog: campus_catalog): string {
  return `${place_name_of(catalog, road.from)} ↔ ${place_name_of(catalog, road.to)}`;
}

export function format_road_spec(road: road_info, include_bike_ban: boolean): string {
  const kind =
    road.road_class === "main_avenue"
      ? "大路"
      : include_bike_ban
        ? "小路 · 禁止骑行"
        : "小路";
  return road.surface === "stairs" ? `${kind} · 有台阶` : kind;
}

export function format_closure_edge(edge: directed_edge, catalog: campus_catalog): string {
  return `${place_name_of(catalog, edge.from)} → ${place_name_of(catalog, edge.to)}`;
}

export function format_plan_failure(error: plan_failure): string {
  switch (error) {
    case "unreachable":
      return "当前条件下路线不可达，请检查出行方式、途经点和封路方向。";
    case "waypoint_matches_endpoint":
      return "起点或终点也是途经点，请移除重复的途经点或更换起终点。";
    case "duplicate_waypoint":
      return "途经点包含重复地点，请检查后重试。";
    case "too_many_waypoints":
      return "最多可添加 5 个途经点。";
    case "invalid_input":
      return "请检查地点、途经点和封路方向。";
  }
}
