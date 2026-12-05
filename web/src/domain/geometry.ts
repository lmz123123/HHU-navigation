import type { campus_catalog, place_id, planned_route, road_id } from "./types";

export type point_2d = readonly [number, number];

export type place_geometry = {
  readonly shape: string;
  readonly anchor: point_2d;
};

export type campus_geometry_data = {
  readonly places: readonly place_geometry[];
  readonly roads: readonly (readonly point_2d[])[];
};

export type road_polyline = {
  readonly points: readonly point_2d[];
  readonly path_data: string;
};

export const map_view_box = {
  min_x: 110,
  min_y: 30,
  width: 1350,
  height: 1180,
  image_width: 1491,
  image_height: 1260,
} as const;

const intersection_epsilon = 1e-9;
const road_hit_radius_squared = 64;
const arrow_start_fraction = 0.4;
const arrow_end_fraction = 0.64;

function clamp_01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function points_equal(left: point_2d, right: point_2d): boolean {
  return left[0] === right[0] && left[1] === right[1];
}

function build_svg_path_data(points: readonly point_2d[]): string {
  if (points.length === 0) return "";
  return "M" + points.map(([x, y]) => `${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`).join("L");
}

export function build_road_polylines(geometry: campus_geometry_data): readonly road_polyline[] {
  return geometry.roads.map((points) => ({
    points,
    path_data: build_svg_path_data(points),
  }));
}

/**
 * 算新线段和已有线段最后一个交点（包含共线重叠的终点）在新线段上的比例。
 *
 * # Arguments
 * - `existing_start`: 已有线段起点。
 * - `existing_end`: 已有线段终点。
 * - `next_start`: 新线段起点。
 * - `next_end`: 新线段终点。
 *
 * # Returns
 * 相交返回 `[0, 1]` 之间的比例，不相交返回 `null`。
 */
function last_segment_intersection(
  existing_start: point_2d,
  existing_end: point_2d,
  next_start: point_2d,
  next_end: point_2d,
): number | null {
  const ax = existing_start[0] - next_start[0];
  const ay = existing_start[1] - next_start[1];
  const ux = existing_end[0] - existing_start[0];
  const uy = existing_end[1] - existing_start[1];
  const vx = next_end[0] - next_start[0];
  const vy = next_end[1] - next_start[1];
  const cross = vx * uy - vy * ux;
  const offset = ax * vy - ay * vx;

  if (Math.abs(cross) > intersection_epsilon) {
    const fraction = (ax * uy - ay * ux) / cross;
    const along_existing = offset / cross;
    if (
      fraction >= -intersection_epsilon &&
      fraction <= 1 + intersection_epsilon &&
      along_existing >= -intersection_epsilon &&
      along_existing <= 1 + intersection_epsilon
    ) {
      return clamp_01(fraction);
    }
    return null;
  }

  if (Math.abs(offset) > intersection_epsilon) return null;
  const length_sq = vx * vx + vy * vy;
  if (length_sq <= intersection_epsilon) return null;

  const first = (ax * vx + ay * vy) / length_sq;
  const last = first + (ux * vx + uy * vy) / length_sq;
  const overlap_end = Math.min(1, Math.max(first, last));
  return overlap_end >= Math.max(0, Math.min(first, last)) ? overlap_end : null;
}

/**
 * 往路线折线末尾加一个点。如果经过共用路口折返，就裁掉多余的回头段。
 *
 * # Arguments
 * - `points`: 当前点列（原地修改）。
 * - `next_point`: 下一个点。
 */
function append_route_point(points: point_2d[], next_point: point_2d): void {
  const start = points[points.length - 1];
  if (start === undefined) {
    points.push(next_point);
    return;
  }
  if (points_equal(start, next_point)) return;

  let best_fraction = 0;
  let cut_index: number | null = null;
  for (let i = 0; i + 1 < points.length; ++i) {
    const hit = last_segment_intersection(points[i]!, points[i + 1]!, start, next_point);
    if (hit !== null && hit > best_fraction + intersection_epsilon) {
      best_fraction = hit;
      cut_index = i;
    }
  }

  if (cut_index !== null) {
    points.splice(cut_index + 1);
    const join: point_2d = [
      start[0] + best_fraction * (next_point[0] - start[0]),
      start[1] + best_fraction * (next_point[1] - start[1]),
    ];
    if (!points_equal(points[points.length - 1]!, join)) {
      points.push(join);
    }
  }

  if (!points_equal(points[points.length - 1]!, next_point)) {
    points.push(next_point);
  }
}

/**
 * 把规划出来的路段拼成 SVG 路径。遇到显式途经点就断开子路径，保留停靠处的折线。
 *
 * # Arguments
 * - `route`: 规划路线。
 * - `catalog`: 校园地图目录。
 * - `polylines`: 道路折线数组。
 *
 * # Returns
 * 拼好的 SVG `path` `d` 字符串。
 */
export function build_route_svg_path(
  route: planned_route,
  catalog: campus_catalog,
  polylines: readonly road_polyline[],
): string {
  const path_parts: string[] = [];
  let active_points: point_2d[] = [];
  let waypoint_cursor = 0;

  for (const segment of route.segments) {
    const road = catalog.roads[segment.road]!;
    const poly = polylines[segment.road]!;
    const ordered_points = segment.from === road.from ? poly.points : [...poly.points].reverse();
    for (const pt of ordered_points) {
      append_route_point(active_points, pt);
    }

    const next_waypoint: place_id | undefined = route.ordered_waypoints[waypoint_cursor];
    if (
      next_waypoint !== undefined &&
      (catalog.places[next_waypoint]?.entrances.includes(segment.to) ?? segment.to === next_waypoint)
    ) {
      path_parts.push(build_svg_path_data(active_points));
      active_points = [];
      waypoint_cursor += 1;
    }
  }

  if (active_points.length > 0) {
    path_parts.push(build_svg_path_data(active_points));
  }
  return path_parts.join("");
}

/**
 * 在道路最长那一段的中间生成一条短路径，用来挂单向封路箭头。
 *
 * # Arguments
 * - `points`: 道路折线点列。
 * - `reverse`: `true` 时箭头反向。
 *
 * # Returns
 * 挂接 `markerEnd` 用的短 SVG `path` `d` 字符串。
 */
export function build_one_way_arrow_path(points: readonly point_2d[], reverse: boolean): string {
  let best_a = points[0]!;
  let best_b = points[1]!;
  let best_len_sq = -1;

  for (let i = 0; i + 1 < points.length; ++i) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len_sq = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    if (len_sq > best_len_sq) {
      best_len_sq = len_sq;
      best_a = a;
      best_b = b;
    }
  }

  const from = reverse ? best_b : best_a;
  const to = reverse ? best_a : best_b;
  const p0: point_2d = [
    from[0] + arrow_start_fraction * (to[0] - from[0]),
    from[1] + arrow_start_fraction * (to[1] - from[1]),
  ];
  const p1: point_2d = [
    from[0] + arrow_end_fraction * (to[0] - from[0]),
    from[1] + arrow_end_fraction * (to[1] - from[1]),
  ];
  return build_svg_path_data([p0, p1]);
}

/**
 * 判断点击位置到线段的距离是否在命中半径（8px）以内。
 *
 * # Arguments
 * - `x`: 点击的 SVG X 坐标。
 * - `y`: 点击的 SVG Y 坐标。
 * - `a`: 线段起点。
 * - `b`: 线段终点。
 *
 * # Returns
 * 命中返回 `true`，否则返回 `false`。
 */
function is_point_near_segment(x: number, y: number, a: point_2d, b: point_2d): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length_sq = dx * dx + dy * dy;
  const fraction = clamp_01(length_sq > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy) / length_sq : 0);
  return (x - a[0] - fraction * dx) ** 2 + (y - a[1] - fraction * dy) ** 2 <= road_hit_radius_squared;
}

/**
 * 找出点击位置附近和当前道路重叠的所有候选道路 id。
 *
 * # Arguments
 * - `clicked_road`: 直接点中的道路 id。
 * - `svg_x`: 点击的 SVG X 坐标。
 * - `svg_y`: 点击的 SVG Y 坐标。
 * - `polylines`: 全部道路折线。
 *
 * # Returns
 * 命中的道路 id 列表（`clicked_road` 排第一）。
 */
export function find_overlapping_roads(
  clicked_road: road_id,
  svg_x: number,
  svg_y: number,
  polylines: readonly road_polyline[],
): readonly road_id[] {
  const hits: road_id[] = [clicked_road];
  for (let i = 0; i < polylines.length; ++i) {
    const candidate_id = i as road_id;
    if (candidate_id === clicked_road) continue;
    const pts = polylines[i]!.points;
    for (let j = 0; j + 1 < pts.length; ++j) {
      if (is_point_near_segment(svg_x, svg_y, pts[j]!, pts[j + 1]!)) {
        hits.push(candidate_id);
        break;
      }
    }
  }
  return hits;
}
