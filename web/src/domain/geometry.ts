import type { campus_catalog, planned_route } from "./types";

export type point_2d = readonly [number, number];
export type lat_lng = [number, number];
export type place_geometry = { readonly shape: string; readonly anchor: point_2d };
export type campus_geometry_data = {
  readonly places: readonly place_geometry[];
  readonly roads: readonly (readonly point_2d[])[];
};

const image_width = 1491;
const image_height = 1260;

export const map_image_bounds: [lat_lng, lat_lng] = [[0, 0], [image_height, image_width]];
export const map_initial_bounds: [lat_lng, lat_lng] = [[50, 110], [1230, 1460]];

export const to_latlng = ([x, y]: point_2d): lat_lng => [image_height - y, x];

/**
 * 把 `campus.json` 里的简化 SVG 多边形路径（M/L/H/V/Z）解析成 Leaflet 坐标环。
 */
export function parse_shape_rings(shape: string): lat_lng[][] {
  const rings: lat_lng[][] = [];
  for (const sub of shape.split("Z")) {
    const tokens = sub.match(/[MLHV]|-?\d+(?:\.\d+)?/g);
    if (!tokens) continue;
    const ring: lat_lng[] = [];
    let x = 0, y = 0;
    for (let i = 0; i < tokens.length; ) {
      const cmd = tokens[i++];
      if (cmd === "M" || cmd === "L") {
        x = Number(tokens[i++]);
        y = Number(tokens[i++]);
        ring.push(to_latlng([x, y]));
      } else if (cmd === "H") {
        x = Number(tokens[i++]);
        ring.push(to_latlng([x, y]));
      } else if (cmd === "V") {
        y = Number(tokens[i++]);
        ring.push(to_latlng([x, y]));
      }
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

export function build_route_latlngs(
  route: planned_route,
  catalog: campus_catalog,
  geometry: campus_geometry_data,
): lat_lng[] {
  const out: lat_lng[] = [];
  for (const seg of route.segments) {
    const road = catalog.roads[seg.road]!;
    const raw = geometry.roads[seg.road]!;
    const pts = seg.from === road.from ? raw : [...raw].reverse();
    for (const p of pts) {
      const ll = to_latlng(p);
      const prev = out[out.length - 1];
      if (!prev || prev[0] !== ll[0] || prev[1] !== ll[1]) out.push(ll);
    }
  }
  return out;
}

export function one_way_arrow_pose(
  points: readonly point_2d[],
  reverse: boolean,
): { readonly pos: lat_lng; readonly deg: number } {
  let a = points[0]!, b = points[1]!, best = -1;
  for (let i = 0; i + 1 < points.length; ++i) {
    const p = points[i]!, q = points[i + 1]!;
    const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    if (d > best) { best = d; a = p; b = q; }
  }
  const [from, to] = reverse ? [b, a] : [a, b];
  return {
    pos: to_latlng([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]),
    deg: (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI,
  };
}
