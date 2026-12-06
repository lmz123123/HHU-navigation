import { Alert, App as AntApp, Badge, Button, Drawer, Flex, Spin, Tooltip, Typography } from "antd";
import { Ban, ChevronDown, ChevronUp, Compass } from "lucide-react";
import { useEffect, useMemo, useReducer, useState } from "react";

import { campus_map_view } from "./components/campus_map_view";
import { road_closure_panel } from "./components/road_closure_panel";
import { route_planner_panel } from "./components/route_planner_panel";
import { format_distance, format_road_label } from "./domain/format";
import { create_initial_state, reduce_navigation_state, type navigation_action, type navigation_state } from "./domain/state";
import { load_navigation_engine_from_url, type navigation_engine } from "./wasm/engine";

type workspace_env = { readonly state: navigation_state; readonly warn: { readonly seq: number; readonly msg: string } | null };

function reduce_env(env: workspace_env, action: navigation_action): workspace_env {
  const { state, warning } = reduce_navigation_state(env.state, action);
  return { state, warn: warning ? { seq: (env.warn?.seq ?? 0) + 1, msg: warning } : env.warn };
}

function render_workspace({ engine }: { readonly engine: navigation_engine }) {
  const { catalog, geometry } = engine;
  const { message } = AntApp.useApp();
  const [{ state, warn }, dispatch] = useReducer(reduce_env, catalog.roads[0]!.id, (r) => ({ state: create_initial_state(r), warn: null }));
  const [panel_open, set_panel_open] = useState(true);
  const [closure_drawer, set_closure_drawer] = useState(false);
  const [focus_seq, set_focus_seq] = useState(0);

  useEffect(() => { if (warn) message.warning(warn.msg); }, [warn?.seq, message]);

  const place_options = useMemo(() => catalog.places.filter((p) => !p.is_junction).map((p) => ({ value: p.id, label: p.name })), [catalog.places]);
  const road_options = useMemo(() => catalog.roads.map((r) => ({ value: r.id, label: `${format_road_label(r, catalog)}（${format_distance(r.distance)}）` })), [catalog]);
  const outcome = useMemo(
    () => (state.start !== null && state.end !== null ? engine.plan_route({ ...state, start: state.start, end: state.end }) : null),
    [engine, state.start, state.end, state.waypoints, state.travel_mode, state.preference, state.waypoint_order, state.closures],
  );

  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh", overflow: "hidden" }}>
      <campus_map_view.view
        catalog={catalog}
        geometry={geometry}
        state={state}
        active_route={outcome?.tag === "ok" ? outcome.value : null}
        focus_route_seq={focus_seq}
        closure_drawer_open={closure_drawer}
        dispatch={dispatch}
        on_open_closure_panel={() => set_closure_drawer(true)}
      />

      <section className="floating_panel" aria-label="路线规划">
        <Flex justify="space-between" align="center" gap={8} style={{ padding: "11px 14px", borderBottom: panel_open ? "1px solid #f1f5f9" : "none" }}>
          <Flex align="center" gap={9} style={{ minWidth: 0 }}>
            <div style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, background: "#0f766e", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Compass size={17} />
            </div>
            <Typography.Text strong ellipsis style={{ fontSize: 15 }}>河海大学常州校区</Typography.Text>
          </Flex>
          <Flex align="center" gap={4}>
            <Tooltip title="道路管制">
              <Badge count={state.closures.length} size="small">
                <Button size="small" type={closure_drawer ? "primary" : "text"} icon={<Ban size={14} />} onClick={() => set_closure_drawer((v) => !v)} />
              </Badge>
            </Tooltip>
            <Tooltip title={panel_open ? "收起面板" : "展开面板"}>
              <Button size="small" type="text" icon={panel_open ? <ChevronUp size={15} /> : <ChevronDown size={15} />} onClick={() => set_panel_open((v) => !v)} />
            </Tooltip>
          </Flex>
        </Flex>

        {panel_open && (
          <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
            <route_planner_panel.view
              catalog={catalog}
              state={state}
              outcome={outcome}
              place_options={place_options}
              dispatch={dispatch}
              on_focus_route={() => set_focus_seq((n) => n + 1)}
              on_open_closures={() => set_closure_drawer(true)}
              on_reset={() => dispatch({ type: "reset_query" })}
            />
          </div>
        )}
      </section>

      <Drawer
        title="道路管制"
        placement="right"
        size={340}
        mask={false}
        open={closure_drawer}
        onClose={() => {
          set_closure_drawer(false);
          if (state.highlight_selected_road) {
            dispatch({ type: "select_road", road_id: state.selected_road, toggle_highlight: true });
          }
        }}
      >
        <road_closure_panel.view catalog={catalog} state={state} road_options={road_options} dispatch={dispatch} />
      </Drawer>
    </div>
  );
}

const workspace = { view: render_workspace };

function render_app() {
  const [engine, set_engine] = useState<navigation_engine | null>(null);
  const [error, set_error] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    load_navigation_engine_from_url()
      .then((e) => { if (active) set_engine(e); })
      .catch((err: unknown) => { if (active) set_error(err instanceof Error ? err.message : String(err)); });
    return () => { active = false; };
  }, []);

  if (error) return <Flex align="center" justify="center" style={{ height: "100vh", padding: 24 }}><Alert type="error" showIcon title="无法初始化导航引擎" description={error} /></Flex>;
  if (!engine) return <Flex align="center" justify="center" style={{ height: "100vh" }}><Spin size="large" /></Flex>;
  return <workspace.view engine={engine} />;
}

export const app_root = { view: render_app };
