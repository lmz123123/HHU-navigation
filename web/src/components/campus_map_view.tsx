import { Button, Flex, Segmented } from "antd";
import L from "leaflet";
import { Eye, Layers, Maximize2 } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { CircleMarker, ImageOverlay, MapContainer, Marker, Polygon, Polyline, Popup, Tooltip, useMap, useMapEvents } from "react-leaflet";

import { format_distance, format_road_label, format_road_spec } from "../domain/format";
import { build_route_latlngs, map_image_bounds, map_initial_bounds, one_way_arrow_pose, parse_shape_rings, to_latlng, type campus_geometry_data } from "../domain/geometry";
import { has_closure, type navigation_action, type navigation_state } from "../domain/state";
import type { campus_catalog, pick_target, place_id, planned_route } from "../domain/types";

const primary_landmarks = new Set([
  "北门（3号门）", "西门（4号门）", "东门（2号门）", "南门（1号门）", "图书馆", "公共教学楼（A/B/F区）",
  "公共教学楼（C/D/E区）", "行政楼", "南体育场（10号）", "北体育场（43号）", "游泳馆", "体育馆", "一食堂", "二食堂", "三食堂", "国际学术交流中心",
]);

const short_label = (name: string) =>
  name.replace("公共教学楼（A/B/F区）", "公教 A/B/F").replace("公共教学楼（C/D/E区）", "公教 C/D/E").replace(/（[^）]*）/g, "").replace("学生宿舍", "宿舍").replace(/科学与工程|与自动化|与金融/g, "");

const badge_icon = (text: string, color: string) =>
  L.divIcon({ className: "", html: `<div class="map_badge_icon" style="background:${color}">${text}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] });

const arrow_icon = (deg: number) =>
  L.divIcon({ className: "", html: `<div style="transform:rotate(${deg}deg);color:#ef4444;font-size:16px;font-weight:900;line-height:1;text-shadow:0 0 3px #fff">➤</div>`, iconSize: [16, 16], iconAnchor: [8, 8] });

function map_controls({ on_dense }: { readonly on_dense: (dense: boolean) => void }) {
  const map = useMap();
  useMapEvents({ zoomend: () => on_dense(map.getZoom() >= 0.4) });
  return (
    <Button
      size="small"
      icon={<Maximize2 size={13} />}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); map.fitBounds(map_initial_bounds); }}
      style={{ position: "absolute", right: 12, bottom: 20, zIndex: 1000 }}
    >
      全图
    </Button>
  );
}

const controls = { view: map_controls };

function render_campus_map_view(props: {
  readonly catalog: campus_catalog;
  readonly geometry: campus_geometry_data;
  readonly state: navigation_state;
  readonly active_route: planned_route | null;
  readonly dispatch: (action: navigation_action) => void;
  readonly on_open_closure_panel: () => void;
}) {
  const { catalog, geometry, state, active_route, dispatch } = props;
  const [show_labels, set_show_labels] = useState(true);
  const [show_roads, set_show_roads] = useState(true);
  const [dense, set_dense] = useState(false);

  const road_lines = useMemo(() => geometry.roads.map((pts) => pts.map(to_latlng)), [geometry.roads]);
  const place_rings = useMemo(() => geometry.places.map((p) => parse_shape_rings(p.shape)), [geometry.places]);
  const route_line = useMemo(() => (active_route ? build_route_latlngs(active_route, catalog, geometry) : []), [active_route, catalog, geometry]);
  const badges = useMemo(() => {
    const m = new Map<place_id, readonly [string, string]>();
    (active_route ? active_route.ordered_waypoints : state.waypoints).forEach((wp, i) => m.set(wp, [String(i + 1), "#d97706"]));
    if (state.start !== null) m.set(state.start, ["起", "#059669"]);
    if (state.end !== null) m.set(state.end, ["终", "#e11d48"]);
    return m;
  }, [state.start, state.end, state.waypoints, active_route]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Flex gap={8} align="center" wrap style={{ position: "absolute", top: 12, left: 52, zIndex: 1000 }}>
        <Segmented<pick_target> size="small" value={state.pick_target} onChange={(target) => dispatch({ type: "set_pick_target", target })} options={[{ value: "start", label: "起点" }, { value: "end", label: "终点" }, { value: "waypoint", label: "途经点" }]} style={{ background: "rgba(255,255,255,0.92)", boxShadow: "0 2px 8px rgba(0,0,0,0.18)" }} />
        <Flex gap={4}>
          <Button size="small" type={show_labels ? "primary" : "default"} icon={<Eye size={13} />} onClick={() => set_show_labels((v) => !v)}>地名</Button>
          <Button size="small" type={show_roads ? "primary" : "default"} icon={<Layers size={13} />} onClick={() => set_show_roads((v) => !v)}>路网</Button>
        </Flex>
      </Flex>

      <MapContainer crs={L.CRS.Simple} bounds={map_initial_bounds} maxBounds={map_image_bounds} maxBoundsViscosity={0.85} minZoom={-1.5} maxZoom={2.5} zoomSnap={0.25} attributionControl={false} style={{ width: "100%", height: "100%" }}>
        <ImageOverlay url="/assets/campus-satellite.jpg" bounds={map_image_bounds} />
        <controls.view on_dense={set_dense} />

        {catalog.roads.map((road) => {
          const pts = road_lines[road.id]!;
          const fwd = has_closure(state.closures, road.from, road.to);
          const rev = has_closure(state.closures, road.to, road.from);
          const closed = fwd || rev;
          const selected = state.highlight_selected_road && state.selected_road === road.id;
          const color = selected ? "#f59e0b" : road.surface === "stairs" ? "#fbbf24" : road.road_class === "main_avenue" ? "#ffffff" : "#7dd3fc";
          const opacity = selected ? 0.9 : show_roads ? (road.road_class === "main_avenue" ? 0.6 : 0.78) : 0;
          const label = format_road_label(road, catalog);
          const meta = `${format_distance(road.distance)} · ${format_road_spec(road, true)}`;

          return (
            <Fragment key={road.id}>
              <Polyline
                positions={pts}
                pathOptions={{ color, weight: selected ? 6 : road.road_class === "main_avenue" ? 3 : 2.5, opacity, dashArray: selected || road.road_class === "main_avenue" ? undefined : "6 6" }}
                eventHandlers={{ click: () => dispatch({ type: "select_road", road_id: road.id, toggle_highlight: false }) }}
              >
                <Tooltip sticky>{`${label} · ${meta}`}</Tooltip>
                <Popup>
                  <Flex vertical gap={8} style={{ minWidth: 160 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{label}</div>
                    <div style={{ fontSize: 12, color: "#64748b" }}>{meta}</div>
                    <Flex gap={6}>
                      <Button size="small" danger={!closed} onClick={() => { dispatch({ type: "set_closure_direction", direction: "both" }); dispatch({ type: "apply_road_closure", road, close: !closed }); }}>
                        {closed ? "恢复通行" : "双向封路"}
                      </Button>
                      <Button size="small" onClick={props.on_open_closure_panel}>详细设置</Button>
                    </Flex>
                  </Flex>
                </Popup>
              </Polyline>

              {closed && (
                <>
                  <Polyline positions={pts} interactive={false} pathOptions={{ color: "#fff", weight: 7, opacity: 0.85 }} />
                  <Polyline positions={pts} interactive={false} pathOptions={{ color: "#ef4444", weight: 4.5, dashArray: "8 6" }} />
                  {fwd !== rev && (() => { const pose = one_way_arrow_pose(geometry.roads[road.id]!, rev); return <Marker position={pose.pos} icon={arrow_icon(pose.deg)} interactive={false} />; })()}
                </>
              )}
            </Fragment>
          );
        })}

        {route_line.length > 1 && (
          <>
            <Polyline positions={route_line} interactive={false} pathOptions={{ color: "#fff", weight: 9 }} />
            <Polyline positions={route_line} interactive={false} pathOptions={{ color: "#2563eb", weight: 5 }} />
          </>
        )}

        {catalog.places.map((place) => {
          if (place.is_junction) return null;
          const anchor = to_latlng(geometry.places[place.id]!.anchor);
          const rings = place_rings[place.id]!;
          const badge = badges.get(place.id);
          const pick = () => dispatch({ type: "pick_place_on_map", place: place.id });
          const show_tip = badge !== undefined || (show_labels && (dense || primary_landmarks.has(place.name)));

          return (
            <Fragment key={place.id}>
              {rings.length > 0 && (
                <Polygon positions={rings} pathOptions={{ color: badge?.[1] ?? "#fff", weight: badge ? 2.5 : 1.2, opacity: badge ? 0.95 : 0.4, fillColor: badge?.[1] ?? "#fff", fillOpacity: badge ? 0.35 : 0.08 }} eventHandlers={{ click: pick }}>
                  <Tooltip sticky>{place.stop_minutes > 0 ? `${place.name}（停留 ${place.stop_minutes} 分钟）` : place.name}</Tooltip>
                </Polygon>
              )}
              {badge ? (
                <Marker position={anchor} icon={badge_icon(badge[0], badge[1])} eventHandlers={{ click: pick }}>
                  <Tooltip permanent direction="bottom" offset={[0, 12]} className="map_label_tip">{place.name}</Tooltip>
                </Marker>
              ) : (
                <CircleMarker center={anchor} radius={5} pathOptions={{ color: "#0f766e", weight: 2, fillColor: "#fff", fillOpacity: 1 }} eventHandlers={{ click: pick }}>
                  {show_tip ? (
                    <Tooltip key="perm" permanent direction="bottom" offset={[0, 6]} className="map_label_tip">{short_label(place.name)}</Tooltip>
                  ) : (
                    <Tooltip key="hover" direction="top">{place.name}</Tooltip>
                  )}
                </CircleMarker>
              )}
            </Fragment>
          );
        })}
      </MapContainer>
    </div>
  );
}

export const campus_map_view = { view: render_campus_map_view };
