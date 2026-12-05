import { Ban, CheckCircle2, Eye, Layers, Maximize2, Minus, Plus, SlidersHorizontal, X } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type MouseEvent, useMemo, useRef, useState } from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";

import { format_distance, format_road_label, format_road_spec } from "../domain/format";
import {
  build_one_way_arrow_path,
  build_route_svg_path,
  find_overlapping_roads,
  map_view_box,
  type campus_geometry_data,
  type road_polyline,
} from "../domain/geometry";
import { has_closure, type navigation_action, type navigation_state } from "../domain/state";
import type { campus_catalog, pick_target, place_id, planned_route, road_id } from "../domain/types";

const route_color = "#2563eb";
const closure_color = "#ef4444";
const arrow_marker_id = "campus_closure_arrow";

// 总览缩放级别默认展示的主要地标名称，放大后自动展示全部 52 处地名。
const primary_landmark_names = new Set<string>([
  "北门（3号门）",
  "西门（4号门）",
  "东门（2号门）",
  "南门（1号门）",
  "图书馆",
  "公共教学楼（A/B/F区）",
  "公共教学楼（C/D/E区）",
  "行政楼",
  "南体育场（10号）",
  "北体育场（43号）",
  "游泳馆",
  "体育馆",
  "一食堂",
  "二食堂",
  "三食堂",
  "国际学术交流中心",
]);

const pick_target_options: readonly {
  readonly value: pick_target;
  readonly label: string;
  readonly dot_cls: string;
}[] = [
  { value: "start", label: "起点", dot_cls: "bg-emerald-500" },
  { value: "end", label: "终点", dot_cls: "bg-rose-500" },
  { value: "waypoint", label: "途经点", dot_cls: "bg-amber-500" },
];

const legend_entries = [
  ["大路", "border-solid border-white/80"],
  ["小路", "border-dashed border-sky-300"],
  ["台阶", "border-dashed border-amber-400"],
  ["路线", "border-solid border-blue-500"],
  ["封闭", "border-dashed border-rose-500"],
] as const;

type hover_item =
  | { readonly kind: "place"; readonly id: place_id }
  | { readonly kind: "road"; readonly id: road_id }
  | null;

function build_place_badges(
  start: place_id | null,
  end: place_id | null,
  waypoints: readonly place_id[],
): ReadonlyMap<place_id, readonly [string, string]> {
  const badges = new Map<place_id, readonly [string, string]>();
  waypoints.forEach((wp, i) => badges.set(wp, [String(i + 1), "#d97706"]));
  if (start !== null) badges.set(start, ["起", "#059669"]);
  if (end !== null) badges.set(end, ["终", "#e11d48"]);
  return badges;
}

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

function short_label_of(name: string): string {
  return name
    .replace("公共教学楼（A/B/F区）", "公教 A/B/F")
    .replace("公共教学楼（C/D/E区）", "公教 C/D/E")
    .replace(/（[^）]*）/g, "")
    .replace("学生宿舍", "宿舍")
    .replace("科学与工程", "")
    .replace("与自动化", "")
    .replace("与金融", "");
}

function render_campus_map_view(props: {
  readonly catalog: campus_catalog;
  readonly geometry: campus_geometry_data;
  readonly polylines: readonly road_polyline[];
  readonly state: navigation_state;
  readonly active_route: planned_route | null;
  readonly dispatch: (action: navigation_action) => void;
  readonly on_open_closure_panel: () => void;
}) {
  const { catalog, polylines, state, active_route, dispatch } = props;
  const svg_ref = useRef<SVGSVGElement | null>(null);
  const panned_ref = useRef(false);
  const [overlaps, set_overlaps] = useState<readonly road_id[]>([]);
  const [hovered, set_hovered] = useState<hover_item>(null);
  const [show_labels, set_show_labels] = useState(true);
  const [show_roads, set_show_roads] = useState(true);
  const [show_all_labels, set_show_all_labels] = useState(false);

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

  const selected_road = catalog.roads[state.selected_road]!;
  const selected_poly = polylines[state.selected_road]!;
  const selected_is_closed =
    has_closure(state.closures, selected_road.from, selected_road.to) ||
    has_closure(state.closures, selected_road.to, selected_road.from);

  return (
    <div className="relative h-full w-full select-none">
      <TransformWrapper
        initialScale={1}
        minScale={0.85}
        maxScale={5}
        centerOnInit
        wheel={{ step: 0.16 }}
        panning={{ velocityDisabled: true }}
        onTransformed={(_, transform) => {
          const dense = transform.scale >= 1.45;
          set_show_all_labels((prev) => (prev === dense ? prev : dense));
        }}
        onPanningStart={() => {
          panned_ref.current = false;
        }}
        onPanning={() => {
          panned_ref.current = true;
        }}
        onPanningStop={() => {
          window.setTimeout(() => {
            panned_ref.current = false;
          }, 0);
        }}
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
                  className="campus_svg_map block h-full w-full"
                  viewBox={`${map_view_box.min_x} ${map_view_box.min_y} ${map_view_box.width} ${map_view_box.height}`}
                  preserveAspectRatio="xMidYMid meet"
                  role="group"
                  aria-label="常州校区卫星地图与路网"
                  onClick={() => {
                    if (panned_ref.current) return;
                    set_overlaps([]);
                    if (state.highlight_selected_road) {
                      dispatch({ type: "select_road", road_id: state.selected_road, toggle_highlight: true });
                    }
                  }}
                >
                  <defs>
                    <marker
                      id={arrow_marker_id}
                      viewBox="0 0 10 10"
                      refX={8}
                      refY={5}
                      markerWidth={4}
                      markerHeight={4}
                      orient="auto"
                    >
                      <path d="M0 0L10 5L0 10Z" fill={closure_color} />
                    </marker>
                  </defs>

                  <image
                    href="/assets/campus-satellite.jpg"
                    width={map_view_box.image_width}
                    height={map_view_box.image_height}
                  />

                  {catalog.roads.map((road) => {
                    const poly = polylines[road.id]!;
                    const label = format_road_label(road, catalog);
                    const road_cls =
                      road.surface === "stairs"
                        ? "road_stairs"
                        : road.road_class === "main_avenue"
                          ? "road_main"
                          : "road_minor";
                    return (
                      <g
                        key={road.id}
                        role="button"
                        tabIndex={0}
                        aria-label={label}
                        className="road_group"
                        onMouseEnter={() => set_hovered({ kind: "road", id: road.id })}
                        onMouseLeave={() =>
                          set_hovered((prev) => (prev?.kind === "road" && prev.id === road.id ? null : prev))
                        }
                        onClick={(e) => pick_road(e, road.id)}
                        onKeyDown={(e) =>
                          on_activate_key(e, () => {
                            set_overlaps([]);
                            dispatch({ type: "select_road", road_id: road.id, toggle_highlight: true });
                          })
                        }
                      >
                        <path d={poly.path_data} className="road_hit" />
                        {show_roads && <path d={poly.path_data} className={road_cls} />}
                      </g>
                    );
                  })}

                  <g fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
                    {state.highlight_selected_road && (
                      <path d={selected_poly.path_data} stroke="#f59e0b" strokeWidth={9} opacity={0.8} />
                    )}
                    {route_path && (
                      <>
                        <path d={route_path} stroke="#ffffff" strokeWidth={10} />
                        <path d={route_path} stroke={route_color} strokeWidth={5.5} />
                      </>
                    )}
                    {catalog.roads.map((road) => {
                      const fwd = has_closure(state.closures, road.from, road.to);
                      const rev = has_closure(state.closures, road.to, road.from);
                      if (!fwd && !rev) return null;
                      const poly = polylines[road.id]!;
                      return (
                        <g key={`closed_${road.id}`}>
                          <path d={poly.path_data} stroke="#ffffff" strokeWidth={7} opacity={0.85} />
                          <path
                            d={poly.path_data}
                            stroke={closure_color}
                            strokeWidth={4.5}
                            strokeDasharray="8 6"
                          />
                          {fwd !== rev && (
                            <path
                              d={build_one_way_arrow_path(poly.points, rev)}
                              stroke={closure_color}
                              strokeWidth={4.5}
                              markerEnd={`url(#${arrow_marker_id})`}
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>

                  {catalog.places.map((place) => {
                    if (place.is_junction) return null;
                    const shape = props.geometry.places[place.id]!;
                    const [ax, ay] = shape.anchor;
                    const badge = badges.get(place.id);
                    const is_hovered = hovered?.kind === "place" && hovered.id === place.id;
                    const show_name =
                      badge !== undefined ||
                      is_hovered ||
                      (show_labels && (show_all_labels || primary_landmark_names.has(place.name)));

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
                        onMouseEnter={() => set_hovered({ kind: "place", id: place.id })}
                        onMouseLeave={() =>
                          set_hovered((prev) => (prev?.kind === "place" && prev.id === place.id ? null : prev))
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!panned_ref.current) select();
                        }}
                        onKeyDown={(e) => on_activate_key(e, select)}
                      >
                        <path d={shape.shape} fillRule="evenodd" className="place_outline" />
                        <circle cx={ax} cy={ay} r={badge ? 14 : is_hovered ? 8 : 6} className="place_symbol" />
                        {badge && (
                          <text x={ax} y={ay} textAnchor="middle" dominantBaseline="central" className="place_badge_text">
                            {badge[0]}
                          </text>
                        )}
                        {show_name && (
                          <text
                            x={ax}
                            y={ay + (badge ? 29 : 21)}
                            textAnchor="middle"
                            className={badge || is_hovered ? "place_caption place_caption_active" : "place_caption"}
                          >
                            {is_hovered || badge ? place.name : short_label_of(place.name)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </TransformComponent>

              {/* 左上角：地图点选目标 + 图层开关 */}
              <div className="pointer-events-none absolute top-3.5 left-3.5 z-10 flex flex-wrap items-center gap-2">
                <div className="pointer-events-auto inline-flex items-center gap-1 rounded-xl bg-white/92 p-1 shadow-md ring-1 ring-black/10 backdrop-blur-md">
                  {pick_target_options.map((opt) => {
                    const active = state.pick_target === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => dispatch({ type: "set_pick_target", target: opt.value })}
                        className={[
                          "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition",
                          active
                            ? "bg-slate-900 text-white shadow-2xs"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                        ].join(" ")}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${opt.dot_cls}`} />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="pointer-events-auto inline-flex items-center gap-0.5 rounded-xl bg-white/92 p-1 shadow-md ring-1 ring-black/10 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => set_show_labels((v) => !v)}
                    className={[
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition",
                      show_labels ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-100",
                    ].join(" ")}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    地名
                  </button>
                  <button
                    type="button"
                    onClick={() => set_show_roads((v) => !v)}
                    className={[
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition",
                      show_roads ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-100",
                    ].join(" ")}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    路网
                  </button>
                </div>
              </div>

              {/* 右上角：悬浮地点 / 路段信息 */}
              {hovered !== null && (
                <div className="pointer-events-none absolute top-3.5 right-3.5 z-10 max-w-xs rounded-xl bg-slate-900/88 px-3.5 py-2 text-xs text-white shadow-lg ring-1 ring-white/10 backdrop-blur-md">
                  {hovered.kind === "place" ? (
                    (() => {
                      const place = catalog.places[hovered.id]!;
                      return (
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold">{place.name}</span>
                          {place.stop_minutes > 0 && (
                            <span className="text-[11px] text-slate-300">{`停留 ${place.stop_minutes} 分钟`}</span>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    (() => {
                      const road = catalog.roads[hovered.id]!;
                      return (
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold">{format_road_label(road, catalog)}</span>
                          <span className="text-[11px] text-slate-300">
                            {`${format_distance(road.distance)} · ${format_road_spec(road, true)}`}
                          </span>
                        </div>
                      );
                    })()
                  )}
                </div>
              )}

              {/* 底部居中：点击路段后的快捷封路条 */}
              {state.highlight_selected_road && (
                <div className="absolute bottom-4 left-1/2 z-20 flex max-w-[92%] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl bg-white/95 px-3.5 py-2 text-xs shadow-xl ring-1 ring-black/10 backdrop-blur-md">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <span>{format_road_label(selected_road, catalog)}</span>
                    <span className="font-normal text-slate-400">
                      {format_distance(selected_road.distance)}
                    </span>
                  </div>

                  {overlaps.length > 1 && overlaps.includes(state.selected_road) && (
                    <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
                      {overlaps.map((rid) => (
                        <button
                          key={rid}
                          type="button"
                          onClick={() => dispatch({ type: "select_road", road_id: rid, toggle_highlight: false })}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                            rid === state.selected_road
                              ? "bg-teal-700 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          {format_road_label(catalog.roads[rid]!, catalog)}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
                    <button
                      type="button"
                      onClick={() => {
                        dispatch({ type: "set_closure_direction", direction: "both" });
                        dispatch({
                          type: "apply_road_closure",
                          road: selected_road,
                          close: !selected_is_closed,
                        });
                      }}
                      className={[
                        "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition",
                        selected_is_closed
                          ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "bg-rose-50 text-rose-600 hover:bg-rose-100",
                      ].join(" ")}
                    >
                      {selected_is_closed ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          恢复通行
                        </>
                      ) : (
                        <>
                          <Ban className="h-3.5 w-3.5" />
                          双向封路
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={props.on_open_closure_panel}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-200"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      详细设置
                    </button>
                    <button
                      type="button"
                      aria-label="关闭路段提示"
                      onClick={() =>
                        dispatch({ type: "select_road", road_id: state.selected_road, toggle_highlight: true })
                      }
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* 左下角：紧凑图例 */}
              <div className="pointer-events-none absolute bottom-3.5 left-3.5 z-10 hidden items-center gap-3 rounded-lg bg-slate-900/75 px-3 py-1.5 text-[11px] text-slate-200 shadow-sm ring-1 ring-white/10 backdrop-blur-md sm:inline-flex">
                {legend_entries.map(([label, style]) => (
                  <span key={label} className="inline-flex items-center gap-1.5">
                    <span className={`inline-block w-3.5 border-t-[2.5px] ${style}`} />
                    {label}
                  </span>
                ))}
              </div>

              {/* 右下角：地图缩放控制条 */}
              <div className="absolute right-3.5 bottom-3.5 z-10 flex flex-col overflow-hidden rounded-xl bg-white/92 text-slate-700 shadow-md ring-1 ring-black/10 backdrop-blur-md">
                <button
                  type="button"
                  aria-label="放大地图"
                  onClick={() => zoom_in(0.35)}
                  disabled={scale >= 4.95}
                  className="flex h-8 w-8 items-center justify-center hover:bg-slate-100 disabled:opacity-35"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="重置视图"
                  title="重置视图"
                  onClick={() => reset_transform()}
                  className="flex h-8 w-8 items-center justify-center border-y border-slate-200/80 hover:bg-slate-100"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="缩小地图"
                  onClick={() => zoom_out(0.35)}
                  disabled={scale <= 0.86}
                  className="flex h-8 w-8 items-center justify-center hover:bg-slate-100 disabled:opacity-35"
                >
                  <Minus className="h-4 w-4" />
                </button>
              </div>
            </>
          );
        }}
      </TransformWrapper>
    </div>
  );
}

export const campus_map_view = { view: render_campus_map_view };
