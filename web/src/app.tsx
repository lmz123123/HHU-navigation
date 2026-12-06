import { Alert, App as AntApp, Badge, Flex, Segmented, Spin, Typography } from "antd";
import { Ban, Compass, Route } from "lucide-react";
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
  const [tab, set_tab] = useState<"route" | "closure">("route");

  useEffect(() => { if (warn) message.warning(warn.msg); }, [warn?.seq, message]);

  const place_options = useMemo(() => catalog.places.filter((p) => !p.is_junction).map((p) => ({ value: p.id, label: p.name })), [catalog.places]);
  const road_options = useMemo(() => catalog.roads.map((r) => ({ value: r.id, label: `${format_road_label(r, catalog)}（${format_distance(r.distance)}）` })), [catalog]);
  const outcome = useMemo(
    () => (state.start !== null && state.end !== null ? engine.plan_route({ ...state, start: state.start, end: state.end }) : null),
    [engine, state.start, state.end, state.waypoints, state.travel_mode, state.preference, state.waypoint_order, state.closures],
  );

  return (
    <div className="app_shell">
      <aside className="app_sidebar">
        <Flex justify="space-between" align="center" gap={8} style={{ padding: "12px 16px", borderBottom: "1px solid #f1f5f9" }}>
          <Flex align="center" gap={10}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: "#0f766e", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Compass size={18} />
            </div>
            <Typography.Text strong style={{ fontSize: 15 }}>河海大学常州校区</Typography.Text>
          </Flex>
          <Segmented<"route" | "closure">
            size="small"
            value={tab}
            onChange={set_tab}
            options={[
              { value: "route", label: "路线", icon: <Route size={13} /> },
              {
                value: "closure",
                icon: <Ban size={13} />,
                label: (
                  <Flex align="center" gap={4}>
                    <span>管制</span>
                    {state.closures.length > 0 && <Badge count={state.closures.length} size="small" />}
                  </Flex>
                ),
              },
            ]}
          />
        </Flex>
        <div style={{ flex: 1, overflowY: "auto", padding: 16 }}>
          {tab === "route" ? (
            <route_planner_panel.view catalog={catalog} state={state} outcome={outcome} place_options={place_options} dispatch={dispatch} on_reset={() => dispatch({ type: "reset_query" })} />
          ) : (
            <road_closure_panel.view catalog={catalog} state={state} road_options={road_options} dispatch={dispatch} />
          )}
        </div>
      </aside>
      <main style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative" }}>
        <campus_map_view.view catalog={catalog} geometry={geometry} state={state} active_route={outcome?.tag === "ok" ? outcome.value : null} dispatch={dispatch} on_open_closure_panel={() => set_tab("closure")} />
      </main>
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
