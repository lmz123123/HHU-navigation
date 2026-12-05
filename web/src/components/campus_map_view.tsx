import { Maximize2, Minus, Plus } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type MouseEvent, useMemo, useRef, useState } from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";

import { format_distance, format_road_label } from "../domain/format";
import {
  build_one_way_arrow_path,
  build_route_svg_path,
  find_overlapping_roads,
  map_view_box,
  type campus_geometry_data,
  type road_polyline,
} from "../domain/geometry";
import { has_closure, type navigation_action, type navigation_state } from "../domain/state";
import type { campus_catalog, place_id, planned_route, road_id } from "../domain/types";

const route_color = "#2563eb";
const closure_color = "#b33e40";
const arrow_marker_id = "campus_closure_arrow";

const legend_entries = [
  ["大路", "border-solid border-[#45695e]"],
  ["小路", "border-dashed border-[#586965]"],
  ["规划路线", "border-solid border-[#2563eb]"],
  ["封闭方向", "border-dashed border-[#b33e40]"],
] as const;

function build_place_badges(
  start: place_id | null,
  end: place_id | null,
  waypoints: readonly place_id[],
): ReadonlyMap<place_id, readonly [string, string]> {
  const badges = new Map<place_id, readonly [string, string]>();
  waypoints.forEach((wp, i) => badges.set(wp, [String(i + 1), "#986311"]));
  if (start !== null) badges.set(start, ["起", "#0a7056"]);
  if (end !== null) badges.set(end, ["终", "#a44c3e"]);
  return badges;
}

/**
 * 用 SVG 当前的屏幕变换矩阵把鼠标视口坐标转成 `viewBox` 坐标。
 *
 * # Arguments
 * - `svg`: SVG 根元素。
 * - `x`: `clientX`。
 * - `y`: `clientY`。
 *
 * # Returns
 * 转换后的 `[svg_x, svg_y]`，拿不到变换矩阵时返回 `null`。
 */
function client_to_svg(svg: SVGSVGElement | null, x: number, y: number): readonly [number, number] | null {
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return null;
  const pt = svg.createSVGPoint();
  pt.x = x;
  pt.y = y;
  const local = pt.matrixTransform(ctm.inverse());
  return [local.x, local.y];
}

function on_activate_key(event: KeyboardEvent<SVGGElement>, fn: () => void): void {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.stopPropagation();
    fn();
  }
}

function render_campus_map_view(props: {
  readonly catalog: campus_catalog;
  readonly geometry: campus_geometry_data;
  readonly polylines: readonly road_polyline[];
  readonly state: navigation_state;
  readonly active_route: planned_route | null;
  readonly dispatch: (action: navigation_action) => void;
}) {
  const { catalog, polylines, state, active_route, dispatch } = props;
  const svg_ref = useRef<SVGSVGElement | null>(null);
  const panned_ref = useRef(false);
  const [overlaps, set_overlaps] = useState<readonly road_id[]>([]);

  const waypoints = active_route ? active_route.ordered_waypoints : state.waypoints;
  const badges = useMemo(
    () => build_place_badges(state.start, state.end, waypoints),
    [state.start, state.end, waypoints],
  );
  const route_path = useMemo(
    () => (active_route ? build_route_svg_path(active_route, catalog, polylines) : ""),
    [active_route, catalog, polylines],
  );

  const pick_road = (event: MouseEvent<SVGGElement>, road_id: road_id) => {
    event.stopPropagation();
    if (panned_ref.current) return;
    const pt = client_to_svg(svg_ref.current, event.clientX, event.clientY);
    const hits = pt ? find_overlapping_roads(road_id, pt[0], pt[1], polylines) : [road_id];
    set_overlaps(hits.length > 1 ? hits : []);
    const chosen = hits.includes(state.selected_road) ? state.selected_road : hits[0]!;
    dispatch({ type: "select_road", road_id: chosen, toggle_highlight: true });
  };

  const selected_poly = polylines[state.selected_road]!;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-[995/783] w-full overflow-hidden rounded-xl border border-[#d6ded4] bg-[#e8eddf]">
        <TransformWrapper
          initialScale={1}
          minScale={1}
          maxScale={4}
          centerOnInit
          wheel={{ step: 0.16 }}
          panning={{ velocityDisabled: true }}
          onPanningStart={() => { panned_ref.current = false; }}
          onPanning={() => { panned_ref.current = true; }}
          onPanningStop={() => { window.setTimeout(() => { panned_ref.current = false; }, 0); }}
        >
          {({ zoomIn: zoom_in, zoomOut: zoom_out, resetTransform: reset_transform, instance }) => {
            const scale = instance.transformState.scale;
            return (
              <>
                <TransformComponent
                  wrapperStyle={{ width: "100%", height: "100%" }}
                  contentStyle={{ width: "100%", height: "100%" }}
                >
                  <svg
                    ref={svg_ref}
                    className="campus_svg_map block h-full w-full select-none"
                    viewBox={`${map_view_box.min_x} ${map_view_box.min_y} ${map_view_box.width} ${map_view_box.height}`}
                    preserveAspectRatio="xMidYMid meet"
                    role="group"
                    aria-label="常州校区地点与道路"
                    onClick={() => set_overlaps([])}
                  >
                    <defs>
                      <marker id={arrow_marker_id} viewBox="0 0 10 10" refX={8} refY={5} markerWidth={4} markerHeight={4} orient="auto">
                        <path d="M0 0L10 5L0 10Z" fill={closure_color} />
                      </marker>
                    </defs>

                    <image href="/assets/campus-plan.jpg" width={map_view_box.image_width} height={map_view_box.image_height} />

                    {catalog.roads.map((road) => {
                      const poly = polylines[road.id]!;
                      const label = format_road_label(road, catalog);
                      return (
                        <g
                          key={road.id}
                          role="button"
                          tabIndex={0}
                          aria-label={label}
                          className="road_group"
                          onClick={(e) => pick_road(e, road.id)}
                          onKeyDown={(e) => on_activate_key(e, () => {
                            set_overlaps([]);
                            dispatch({ type: "select_road", road_id: road.id, toggle_highlight: true });
                          })}
                        >
                          <title>{`${label} · ${format_distance(road.distance)}`}</title>
                          <path d={poly.path_data} className="road_hit" />
                          <path d={poly.path_data} className={road.road_class === "main_avenue" ? "road_main" : "road_minor"} />
                        </g>
                      );
                    })}

                    <g fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
                      {state.highlight_selected_road && (
                        <path d={selected_poly.path_data} stroke="#d29435" strokeWidth={9} />
                      )}
                      {route_path && (
                        <>
                          <path d={route_path} stroke="#ffffff" strokeWidth={7} />
                          <path d={route_path} stroke={route_color} strokeWidth={4.5} />
                        </>
                      )}
                      {catalog.roads.map((road) => {
                        const fwd = has_closure(state.closures, road.from, road.to);
                        const rev = has_closure(state.closures, road.to, road.from);
                        if (!fwd && !rev) return null;
                        const poly = polylines[road.id]!;
                        return (
                          <g key={`closed_${road.id}`}>
                            <path d={poly.path_data} stroke={closure_color} strokeWidth={4} strokeDasharray="7 5" />
                            {fwd !== rev && (
                              <path
                                d={build_one_way_arrow_path(poly.points, rev)}
                                stroke={closure_color}
                                strokeWidth={4}
                                markerEnd={`url(#${arrow_marker_id})`}
                              />
                            )}
                          </g>
                        );
                      })}
                    </g>

                    {catalog.places.map((place) => {
                      const shape = props.geometry.places[place.id]!;
                      const [ax, ay] = shape.anchor;
                      const badge = badges.get(place.id);
                      const select = () => {
                        set_overlaps([]);
                        dispatch({ type: "pick_place_on_map", place: place.id });
                      };
                      return (
                        <g
                          key={place.id}
                          role="button"
                          tabIndex={0}
                          aria-label={place.name}
                          style={{ "--mark_color": badge?.[1] ?? "transparent" } as CSSProperties}
                          className={badge ? "place_group place_marked" : "place_group"}
                          onClick={(e) => { e.stopPropagation(); if (!panned_ref.current) select(); }}
                          onKeyDown={(e) => on_activate_key(e, select)}
                        >
                          <title>{place.name}</title>
                          <path d={shape.shape} fillRule="evenodd" className="place_outline" />
                          <circle cx={ax} cy={ay} r={badge ? 12 : 9} className="place_symbol" />
                          <text x={ax} y={ay} textAnchor="middle" dominantBaseline="central" className="place_label">
                            {badge?.[0] ?? String(place.id + 1)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </TransformComponent>

                <div className="absolute right-2.5 bottom-2.5 z-10 inline-flex items-center overflow-hidden rounded-lg border border-[#cbd4cb] bg-[#fffefa] text-[#244e41] shadow-sm">
                  <button type="button" aria-label="缩小地图" onClick={() => zoom_out(0.35)} disabled={scale <= 1.01} className="flex h-8 w-8 items-center justify-center hover:bg-[#edf3ee] disabled:opacity-40">
                    <Minus className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="查看全图" onClick={() => reset_transform()} className="flex h-8 items-center gap-1 border-x border-[#dce3d9] px-2.5 text-xs font-semibold hover:bg-[#edf3ee]">
                    <Maximize2 className="h-3.5 w-3.5" />
                    全图
                  </button>
                  <button type="button" aria-label="放大地图" onClick={() => zoom_in(0.35)} disabled={scale >= 3.99} className="flex h-8 w-8 items-center justify-center hover:bg-[#edf3ee] disabled:opacity-40">
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </>
            );
          }}
        </TransformWrapper>
      </div>

      {overlaps.length > 1 && overlaps.includes(state.selected_road) && (
        <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[#dce3d9] bg-[#f8faf7] px-3 py-2 text-xs">
          <span className="font-semibold text-[#546a62]">此处重叠的路段：</span>
          {overlaps.map((rid) => (
            <button
              key={rid}
              type="button"
              onClick={() => dispatch({ type: "select_road", road_id: rid, toggle_highlight: false })}
              className={`rounded-md px-2.5 py-1 font-medium ${
                rid === state.selected_road
                  ? "bg-[#22644f] text-white"
                  : "border border-[#cfd8d0] bg-white text-[#1e302d] hover:bg-[#edf3ee]"
              }`}
            >
              {format_road_label(catalog.roads[rid]!, catalog)}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#50635c]">
        {legend_entries.map(([label, style]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className={`inline-block w-4 border-t-[3px] ${style}`} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

export const campus_map_view = { view: render_campus_map_view };
