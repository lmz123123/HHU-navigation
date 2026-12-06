import { Button, Flex, Tag } from "antd";
import L from "leaflet";
import { Eye, Layers, Maximize2 } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  CircleMarker,
  ImageOverlay,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Popup,
  Tooltip,
  ZoomControl,
  useMap,
  useMapEvents,
} from "react-leaflet";

import { format_distance, format_road_label, format_road_spec, place_name_of } from "../domain/format";
import {
  build_route_latlngs,
  map_image_bounds,
  map_initial_bounds,
  one_way_arrow_pose,
  parse_shape_rings,
  to_latlng,
  type campus_geometry_data,
  type lat_lng,
} from "../domain/geometry";
import { has_closure, type navigation_action, type navigation_state } from "../domain/state";
import type { campus_catalog, place_id, place_info, planned_route, road_info } from "../domain/types";

const primary_landmarks = new Set([
  "北门（3号门）", "西门（4号门）", "东门（2号门）", "南门（1号门）", "图书馆", "公共教学楼（A/B/F区）",
  "公共教学楼（C/D/E区）", "行政楼", "南体育场（10号）", "北体育场（43号）", "游泳馆", "体育馆",
  "一食堂", "二食堂", "三食堂", "国际学术交流中心",
]);

const short_label = (name: string) =>
  name
    .replace("公共教学楼（A/B/F区）", "公教 A/B/F")
    .replace("公共教学楼（C/D/E区）", "公教 C/D/E")
    .replace(/（[^）]*）/g, "")
    .replace("学生宿舍", "宿舍")
    .replace(/科学与工程|与自动化|与金融/g, "");

const pin_icon = (text: string, color: string) =>
  L.divIcon({
    className: "",
    html: `<svg width="38" height="48" viewBox="0 0 38 48" class="map_pin_svg"><path d="M19 2C10.2 2 3 9.2 3 18c0 11.4 16 27 16 27s16-15.6 16-27C35 9.2 27.8 2 19 2z" fill="${color}" stroke="#fff" stroke-width="2.6"/><circle cx="19" cy="17.5" r="10.5" fill="rgba(0,0,0,0.12)"/><text x="19" y="22" text-anchor="middle" fill="#fff" font-size="14" font-weight="800">${text}</text></svg>`,
    iconSize: [38, 48],
    iconAnchor: [19, 46],
    popupAnchor: [0, -40],
  });

const arrow_icon = (deg: number) =>
  L.divIcon({
    className: "",
    html: `<div style="transform:rotate(${deg}deg);color:#ef4444;font-size:16px;font-weight:900;line-height:1;text-shadow:0 0 3px #fff">➤</div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });

function map_bridge(props: {
  readonly route_line: readonly lat_lng[];
  readonly focus_seq: number;
  readonly reset_seq: number;
  readonly on_dense: (dense: boolean) => void;
  readonly on_clear_highlight: () => void;
}) {
  const map = useMap();
  useMapEvents({
    zoomend: () => props.on_dense(map.getZoom() >= 0.35),
    click: () => props.on_clear_highlight(),
    popupopen: (e) => {
      const el = e.popup.getElement();
      const ll = e.popup.getLatLng();
      if (!el || !ll) return;
      const pt = map.latLngToContainerPoint(ll);
      const size = map.getSize();
      const below = pt.y < 190;
      const half_w = Math.max(el.offsetWidth / 2, 120);
      const min_x = (window.innerWidth > 720 ? 392 : 12) + half_w;
      const max_x = size.x - 12 - half_w;
      const dx = pt.x < min_x ? Math.round(min_x - pt.x) : pt.x > max_x ? Math.round(max_x - pt.x) : 0;
      const tip_dx = Math.max(-(half_w - 22), Math.min(half_w - 22, -dx));
      el.classList.toggle("popup_below", below);
      el.style.translate = `${dx}px ${below ? "calc(100% + 36px)" : "0px"}`;
      el.style.setProperty("--tip_dx", `${tip_dx}px`);
    },
  });

  useEffect(() => {
    if (props.focus_seq > 0 && props.route_line.length > 1) {
      const pad_left = window.innerWidth > 720 ? 404 : 30;
      map.fitBounds(L.latLngBounds([...props.route_line]), { paddingTopLeft: [pad_left, 60], paddingBottomRight: [48, 48], maxZoom: 1.5 });
    }
  }, [props.focus_seq, map]);

  useEffect(() => {
    if (props.reset_seq > 0) map.fitBounds(map_initial_bounds);
  }, [props.reset_seq, map]);

  return null;
}

const bridge = { view: map_bridge };

function place_popup_content(props: {
  readonly place: place_info;
  readonly state: navigation_state;
  readonly dispatch: (action: navigation_action) => void;
}) {
  const map = useMap();
  const { place, state, dispatch } = props;
  const is_start = state.start === place.id;
  const is_end = state.end === place.id;
  const is_wp = state.waypoints.includes(place.id);
  const run = (fn: () => void) => { fn(); map.closePopup(); };

  return (
    <Flex vertical gap={8} style={{ minWidth: 185 }}>
      <Flex align="center" justify="space-between" gap={6}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>{place.name}</span>
        {place.stop_minutes > 0 && <Tag color="gold" style={{ margin: 0, fontSize: 11 }}>{`停留 ${place.stop_minutes}分`}</Tag>}
      </Flex>
      <Flex gap={6}>
        <Button size="small" type={is_start ? "primary" : "default"} style={is_start ? { background: "#059669", borderColor: "#059669" } : undefined} onClick={() => run(() => dispatch({ type: "set_start", place: is_start ? null : place.id }))}>
          {is_start ? "取消起点" : "设为起点"}
        </Button>
        <Button size="small" danger type={is_end ? "primary" : "default"} onClick={() => run(() => dispatch({ type: "set_end", place: is_end ? null : place.id }))}>
          {is_end ? "取消终点" : "设为终点"}
        </Button>
        <Button
          size="small"
          type={is_wp ? "primary" : "default"}
          style={is_wp ? { background: "#d97706", borderColor: "#d97706" } : undefined}
          onClick={() => run(() => dispatch({ type: "set_waypoints", waypoints: is_wp ? state.waypoints.filter((w) => w !== place.id) : [...state.waypoints, place.id] }))}
        >
          {is_wp ? "移除途经" : "+ 途经"}
        </Button>
      </Flex>
    </Flex>
  );
}

const place_popup = { view: place_popup_content };

function road_popup_content(props: {
  readonly road: road_info;
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly dispatch: (action: navigation_action) => void;
  readonly on_open_closure_panel: () => void;
}) {
  const { road, catalog, state, dispatch } = props;
  const fwd = has_closure(state.closures, road.from, road.to);
  const rev = has_closure(state.closures, road.to, road.from);
  const both = fwd && rev;

  const toggle_dir = (dir: "both" | "forward" | "reverse", is_closed: boolean) => {
    dispatch({ type: "set_closure_direction", direction: dir });
    dispatch({ type: "apply_road_closure", road, close: !is_closed });
  };

  return (
    <Flex vertical gap={8} style={{ minWidth: 205 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 13 }}>{format_road_label(road, catalog)}</div>
        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{`${format_distance(road.distance)} · ${format_road_spec(road, true)}`}</div>
      </div>
      <Flex gap={6} wrap>
        <Button size="small" danger type={both ? "primary" : "default"} onClick={() => toggle_dir("both", both)}>
          {both ? "恢复双向" : "双向封路"}
        </Button>
        <Button size="small" danger type={fwd && !both ? "primary" : "default"} onClick={() => toggle_dir("forward", fwd)}>
          {`${short_label(place_name_of(catalog, road.from))} →`}
        </Button>
        <Button size="small" danger type={rev && !both ? "primary" : "default"} onClick={() => toggle_dir("reverse", rev)}>
          {`${short_label(place_name_of(catalog, road.to))} →`}
        </Button>
        <Button size="small" type="text" onClick={props.on_open_closure_panel}>全部管制</Button>
      </Flex>
    </Flex>
  );
}

const road_popup = { view: road_popup_content };

function render_campus_map_view(props: {
  readonly catalog: campus_catalog;
  readonly geometry: campus_geometry_data;
  readonly state: navigation_state;
  readonly active_route: planned_route | null;
  readonly focus_route_seq: number;
  readonly closure_drawer_open: boolean;
  readonly dispatch: (action: navigation_action) => void;
  readonly on_open_closure_panel: () => void;
}) {
  const { catalog, geometry, state, active_route, dispatch } = props;
  const clear_highlight = () => {
    if (state.highlight_selected_road) {
      dispatch({ type: "select_road", road_id: state.selected_road, toggle_highlight: true });
    }
  };
  const [show_labels, set_show_labels] = useState(true);
  const [show_roads, set_show_roads] = useState(true);
  const [dense, set_dense] = useState(false);
  const [reset_seq, set_reset_seq] = useState(0);

  const road_lines = useMemo(() => geometry.roads.map((pts) => pts.map(to_latlng)), [geometry.roads]);
  const place_rings = useMemo(() => geometry.places.map((p) => parse_shape_rings(p.shape)), [geometry.places]);
  const route_line = useMemo(() => (active_route ? build_route_latlngs(active_route, catalog, geometry) : []), [active_route, catalog, geometry]);
  const badges = useMemo(() => {
    const m = new Map<place_id, readonly [string, string, string]>();
    (active_route ? active_route.ordered_waypoints : state.waypoints).forEach((wp, i) => m.set(wp, [String(i + 1), "#d97706", `${i + 1}`]));
    if (state.start !== null) m.set(state.start, ["起", "#059669", "起"]);
    if (state.end !== null) m.set(state.end, ["终", "#dc2626", "终"]);
    return m;
  }, [state.start, state.end, state.waypoints, active_route]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Flex gap={4} align="center" className="floating_bar map_toolbar">
        <Button size="small" type={show_labels ? "primary" : "text"} icon={<Eye size={13} />} onClick={() => set_show_labels((v) => !v)}>地名</Button>
        <Button size="small" type={show_roads ? "primary" : "text"} icon={<Layers size={13} />} onClick={() => set_show_roads((v) => !v)}>路网</Button>
        <Button size="small" type="text" icon={<Maximize2 size={13} />} onClick={() => set_reset_seq((n) => n + 1)}>全图</Button>
      </Flex>

      <MapContainer
        crs={L.CRS.Simple}
        bounds={map_initial_bounds}
        maxBounds={map_image_bounds}
        maxBoundsViscosity={0.85}
        minZoom={-1.5}
        maxZoom={2.5}
        zoomSnap={0.25}
        zoomControl={false}
        attributionControl={false}
        style={{ width: "100%", height: "100%" }}
      >
        <ImageOverlay url="/assets/campus-satellite.jpg" bounds={map_image_bounds} />
        <ZoomControl position="bottomright" />
        <bridge.view route_line={route_line} focus_seq={props.focus_route_seq} reset_seq={reset_seq} on_dense={set_dense} on_clear_highlight={clear_highlight} />

        {catalog.roads.map((road) => {
          const pts = road_lines[road.id]!;
          const fwd = has_closure(state.closures, road.from, road.to);
          const rev = has_closure(state.closures, road.to, road.from);
          const closed = fwd || rev;
          const selected = state.highlight_selected_road && state.selected_road === road.id;
          const color = selected ? "#f59e0b" : road.surface === "stairs" ? "#fbbf24" : road.road_class === "main_avenue" ? "#ffffff" : "#7dd3fc";
          const opacity = selected ? 0.9 : show_roads ? (road.road_class === "main_avenue" ? 0.52 : 0.72) : 0;

          return (
            <Fragment key={road.id}>
              <Polyline
                positions={pts}
                pathOptions={{ color, weight: selected ? 6 : road.road_class === "main_avenue" ? 3 : 2.4, opacity, dashArray: selected || road.road_class === "main_avenue" ? undefined : "6 6" }}
                eventHandlers={{
                  click: () => dispatch({ type: "select_road", road_id: road.id, toggle_highlight: false }),
                  popupclose: () => {
                    if (!props.closure_drawer_open && state.selected_road === road.id && state.highlight_selected_road) {
                      dispatch({ type: "select_road", road_id: road.id, toggle_highlight: true });
                    }
                  },
                }}
              >
                <Tooltip sticky>{`${format_road_label(road, catalog)} · ${format_distance(road.distance)} · ${format_road_spec(road, true)}`}</Tooltip>
                <Popup autoPan={false}>
                  <road_popup.view road={road} catalog={catalog} state={state} dispatch={dispatch} on_open_closure_panel={props.on_open_closure_panel} />
                </Popup>
              </Polyline>

              {closed && (
                <>
                  <Polyline positions={pts} interactive={false} pathOptions={{ color: "#fff", weight: 7.5, opacity: 0.9 }} />
                  <Polyline positions={pts} interactive={false} pathOptions={{ color: "#ef4444", weight: 4.5, dashArray: "8 6" }} />
                  {fwd !== rev && (() => { const pose = one_way_arrow_pose(geometry.roads[road.id]!, rev); return <Marker position={pose.pos} icon={arrow_icon(pose.deg)} interactive={false} />; })()}
                </>
              )}
            </Fragment>
          );
        })}

        {route_line.length > 1 && (
          <>
            <Polyline positions={route_line} interactive={false} pathOptions={{ color: "#ffffff", weight: 10, opacity: 0.95 }} />
            <Polyline positions={route_line} interactive={false} pathOptions={{ color: "#2563eb", weight: 5.5 }} />
          </>
        )}

        {catalog.places.map((place) => {
          if (place.is_junction) return null;
          const anchor = to_latlng(geometry.places[place.id]!.anchor);
          const rings = place_rings[place.id]!;
          const badge = badges.get(place.id);
          const show_tip = show_labels && (dense || primary_landmarks.has(place.name));

          return (
            <Fragment key={place.id}>
              {rings.length > 0 && (
                <Polygon
                  positions={rings}
                  pathOptions={{ color: badge?.[1] ?? "#fff", weight: badge ? 2.8 : 1.1, opacity: badge ? 0.95 : 0.35, fillColor: badge?.[1] ?? "#fff", fillOpacity: badge ? 0.34 : 0.06 }}
                >
                  <Tooltip sticky>{place.stop_minutes > 0 ? `${place.name}（停留 ${place.stop_minutes} 分钟）` : place.name}</Tooltip>
                  <Popup autoPan={false}><place_popup.view place={place} state={state} dispatch={dispatch} /></Popup>
                </Polygon>
              )}

              {badge ? (
                <>
                  <CircleMarker center={anchor} radius={6} interactive={false} pathOptions={{ color: "#fff", weight: 2, fillColor: badge[1], fillOpacity: 1 }} />
                  <Marker position={anchor} icon={pin_icon(badge[0], badge[1])} zIndexOffset={badge[2] === "起" || badge[2] === "终" ? 1100 : 1000}>
                    <Tooltip key="pin" permanent direction="bottom" offset={[0, 6]} className="map_pin_tip">{`${badge[2]} · ${short_label(place.name)}`}</Tooltip>
                    <Popup autoPan={false}><place_popup.view place={place} state={state} dispatch={dispatch} /></Popup>
                  </Marker>
                </>
              ) : (
                <CircleMarker center={anchor} radius={5} pathOptions={{ color: "#0f766e", weight: 2, fillColor: "#fff", fillOpacity: 1 }}>
                  {show_tip ? (
                    <Tooltip key="perm" permanent direction="bottom" offset={[0, 6]} className="map_label_tip">{short_label(place.name)}</Tooltip>
                  ) : (
                    <Tooltip key="hover" direction="auto">{place.name}</Tooltip>
                  )}
                  <Popup autoPan={false}><place_popup.view place={place} state={state} dispatch={dispatch} /></Popup>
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
