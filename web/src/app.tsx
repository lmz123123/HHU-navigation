import { Ban, Compass, Route } from "lucide-react";
import { useEffect, useMemo, useReducer, useState } from "react";
import { Toaster, toast } from "sonner";

import { campus_map_view } from "./components/campus_map_view";
import { road_closure_panel } from "./components/road_closure_panel";
import { route_planner_panel } from "./components/route_planner_panel";
import { format_distance, format_road_label } from "./domain/format";
import { build_road_polylines } from "./domain/geometry";
import {
  create_initial_state,
  reduce_navigation_state,
  type navigation_action,
  type navigation_state,
} from "./domain/state";
import type { plan_outcome } from "./domain/types";
import { load_navigation_engine_from_url, type navigation_engine } from "./wasm/engine";

type sidebar_tab = "route" | "closure";

type engine_load_state =
  | { readonly tag: "loading" }
  | { readonly tag: "ready"; readonly engine: navigation_engine }
  | { readonly tag: "failed"; readonly message: string };

type warning_event = {
  readonly seq: number;
  readonly message: string;
};

type workspace_envelope = {
  readonly state: navigation_state;
  readonly last_warning: warning_event | null;
};

function reduce_workspace_envelope(
  envelope: workspace_envelope,
  action: navigation_action,
): workspace_envelope {
  const { state, warning } = reduce_navigation_state(envelope.state, action);
  const next_seq = (envelope.last_warning?.seq ?? 0) + 1;
  return {
    state,
    last_warning: warning !== null ? { seq: next_seq, message: warning } : envelope.last_warning,
  };
}

function render_navigation_workspace(props: { readonly engine: navigation_engine }) {
  const { engine } = props;
  const { catalog, geometry } = engine;
  const [envelope, dispatch] = useReducer(reduce_workspace_envelope, catalog.roads[0]!.id, (default_road) => ({
    state: create_initial_state(default_road),
    last_warning: null,
  }));
  const { state, last_warning } = envelope;
  const [active_tab, set_active_tab] = useState<sidebar_tab>("route");

  useEffect(() => {
    if (last_warning !== null) {
      toast.warning(last_warning.message);
    }
  }, [last_warning?.seq]);

  const polylines = useMemo(() => build_road_polylines(geometry), [geometry]);
  const place_items = useMemo(
    () =>
      catalog.places
        .filter((p) => !p.is_junction)
        .map((p, idx) => ({ id: p.id, label: p.name, subtitle: `${idx + 1}号` })),
    [catalog.places],
  );
  const road_items = useMemo(
    () =>
      catalog.roads.map((r) => ({
        id: r.id,
        label: format_road_label(r, catalog),
        subtitle: format_distance(r.distance),
      })),
    [catalog],
  );

  // 选定起终点后直接同步调用 WASM 实时规划路线。
  const outcome: plan_outcome | null = useMemo(() => {
    if (state.start === null || state.end === null) return null;
    return engine.plan_route({
      start: state.start,
      end: state.end,
      waypoints: state.waypoints,
      travel_mode: state.travel_mode,
      preference: state.preference,
      waypoint_order: state.waypoint_order,
      closures: state.closures,
    });
  }, [
    engine,
    state.start,
    state.end,
    state.waypoints,
    state.travel_mode,
    state.preference,
    state.waypoint_order,
    state.closures,
  ]);

  const active_route = outcome !== null && outcome.tag === "ok" ? outcome.value : null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 lg:flex-row">
      <Toaster position="top-center" richColors />

      <aside className="z-20 flex max-h-[48vh] w-full shrink-0 flex-col border-b border-slate-200 bg-white shadow-sm lg:max-h-none lg:w-[392px] lg:border-r lg:border-b-0">
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <Compass className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
                河海大学常州校区
              </h1>
            </div>
          </div>

          <nav aria-label="功能切换" className="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => set_active_tab("route")}
              className={[
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition",
                active_tab === "route"
                  ? "bg-white text-teal-700 shadow-2xs ring-1 ring-black/5"
                  : "text-slate-500 hover:text-slate-800",
              ].join(" ")}
            >
              <Route className="h-3.5 w-3.5" />
              路线
            </button>
            <button
              type="button"
              onClick={() => set_active_tab("closure")}
              className={[
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition",
                active_tab === "closure"
                  ? "bg-white text-teal-700 shadow-2xs ring-1 ring-black/5"
                  : "text-slate-500 hover:text-slate-800",
              ].join(" ")}
            >
              <Ban className="h-3.5 w-3.5" />
              管制
              {state.closures.length > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                  {state.closures.length}
                </span>
              )}
            </button>
          </nav>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {active_tab === "route" ? (
            <route_planner_panel.view
              catalog={catalog}
              state={state}
              outcome={outcome}
              place_items={place_items}
              dispatch={dispatch}
              on_reset={() => dispatch({ type: "reset_query" })}
            />
          ) : (
            <road_closure_panel.view
              catalog={catalog}
              state={state}
              road_items={road_items}
              dispatch={dispatch}
            />
          )}
        </div>
      </aside>

      <main className="relative min-h-0 flex-1 overflow-hidden bg-[#161e1b]">
        <campus_map_view.view
          catalog={catalog}
          geometry={geometry}
          polylines={polylines}
          state={state}
          active_route={active_route}
          dispatch={dispatch}
          on_open_closure_panel={() => set_active_tab("closure")}
        />
      </main>
    </div>
  );
}

const navigation_workspace = { view: render_navigation_workspace };

function render_app() {
  const [load_state, set_load_state] = useState<engine_load_state>({ tag: "loading" });

  useEffect(() => {
    let active = true;
    load_navigation_engine_from_url()
      .then((engine) => {
        if (active) set_load_state({ tag: "ready", engine });
      })
      .catch((err: unknown) => {
        if (active) set_load_state({ tag: "failed", message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      active = false;
    };
  }, []);

  if (load_state.tag === "loading") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在加载校园地图与导航引擎…
      </div>
    );
  }
  if (load_state.tag === "failed") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-sm text-rose-700 shadow-sm">
          <h1 className="text-base font-semibold">无法初始化导航引擎</h1>
          <p className="mt-2 leading-relaxed">{load_state.message}</p>
        </div>
      </div>
    );
  }
  return <navigation_workspace.view engine={load_state.engine} />;
}

export const app_root = { view: render_app };
