import * as icons from "lucide-react";
import { type FormEvent, useEffect, useMemo, useReducer, useState } from "react";
import { Toaster, toast } from "sonner";

import { campus_map_view } from "./components/campus_map_view";
import { road_closure_panel } from "./components/road_closure_panel";
import { route_planner_panel } from "./components/route_planner_panel";
import { segmented_toggle, type toggle_choice } from "./components/segmented_toggle";
import { format_distance, format_road_label, place_name_of } from "./domain/format";
import { build_road_polylines } from "./domain/geometry";
import {
  create_initial_state,
  reduce_navigation_state,
  type navigation_action,
  type navigation_state,
} from "./domain/state";
import type { pick_target, plan_outcome } from "./domain/types";
import { load_navigation_engine_from_url, type navigation_engine } from "./wasm/engine";

const pick_target_choices: readonly toggle_choice<pick_target>[] = [
  { value: "start", label: "起点" },
  { value: "end", label: "终点" },
  { value: "waypoint", label: "途经点" },
];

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

/**
 * 包装状态更新逻辑，给新产生的警告编个序号，方便外层 `useEffect` 弹 toast。
 *
 * # Arguments
 * - `envelope`: 当前状态和最近一条警告。
 * - `action`: 用户操作。
 *
 * # Returns
 * 更新后的 `workspace_envelope`。
 */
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
  const [search_input, set_search_input] = useState("");

  // 只在 effect 里弹 toast，避免 StrictMode 下 reducer 跑两遍弹出重复提示。
  useEffect(() => {
    if (last_warning !== null) {
      toast.warning(last_warning.message);
    }
  }, [last_warning?.seq]);

  const polylines = useMemo(
    () => build_road_polylines(geometry),
    [geometry],
  );
  const place_items = useMemo(
    () => catalog.places.map((p) => ({ id: p.id, label: p.name, subtitle: `${p.id + 1}号` })),
    [catalog.places],
  );
  const road_items = useMemo(
    () => catalog.roads.map((r) => ({ id: r.id, label: format_road_label(r, catalog), subtitle: format_distance(r.distance) })),
    [catalog],
  );

  // 参数一变就直接同步调 WASM 重算路线，不额外存异步状态。
  const outcome: plan_outcome | null = useMemo(() => {
    if (!state.query_active || state.start === null || state.end === null) return null;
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
    state.query_active,
    state.start,
    state.end,
    state.waypoints,
    state.travel_mode,
    state.preference,
    state.waypoint_order,
    state.closures,
  ]);

  const active_route = outcome !== null && outcome.tag === "ok" ? outcome.value : null;

  const handle_place_search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const match = engine.find_place(search_input);
    if (match === null) {
      toast.warning("未找到地点，请输入完整名称。");
      return;
    }
    dispatch({ type: "pick_place_on_map", place: match });
  };

  return (
    <div className="min-h-screen bg-[#f3f5f0]">
      <Toaster position="top-center" richColors />

      <header className="bg-[#184b40] text-white">
        <div className="mx-auto flex max-w-[1440px] items-center gap-3.5 px-4 py-5 sm:px-8">
          <div className="rounded-[14px] bg-[#285b50] p-2.5" aria-hidden="true">
            <icons.Map className="h-7 w-7 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold leading-tight sm:text-[30px]">河海大学校园导航</h1>
            <p className="mt-1 text-[13px] text-[#d2e5d9]">常州校区 · 步行与骑行路线规划（C++20 Freestanding WASM 核心）</p>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1440px] grid-cols-1 items-start gap-[18px] px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(340px,0.93fr)]">
        <section className="nav_card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[21px] font-semibold text-[#1e302d]">校园地图</h2>
            <span className="text-[13px] text-[#546a62]">道路分类和距离为演示数据</span>
          </div>

          <segmented_toggle.view
            label="将地点设为"
            value={state.pick_target}
            choices={pick_target_choices}
            on_change={(target) => dispatch({ type: "set_pick_target", target })}
          />

          <form onSubmit={handle_place_search} className="flex items-center gap-2">
            <input
              type="text"
              value={search_input}
              onChange={(e) => set_search_input(e.target.value)}
              placeholder="输入完整地点名称，例如图书馆"
              aria-label="完整地点名称"
              className="min-w-0 flex-1 rounded-[10px] border border-[#cfd8d0] bg-white px-3 py-2 text-sm text-[#1e302d] outline-none focus:border-[#22644f] focus:ring-2 focus:ring-[#22644f]/20"
            />
            <button
              type="submit"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#22644f] bg-white px-4 text-sm font-medium text-[#22644f] hover:bg-[#eef6f2]"
            >
              <icons.Search className="h-4 w-4" />
              检索
            </button>
          </form>

          <campus_map_view.view
            catalog={catalog}
            geometry={geometry}
            polylines={polylines}
            state={state}
            active_route={active_route}
            dispatch={dispatch}
          />

          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm font-semibold text-[#30594d]">
            <span>{`起点　${state.start !== null ? place_name_of(catalog, state.start) : "未选择"}`}</span>
            <span>{`终点　${state.end !== null ? place_name_of(catalog, state.end) : "未选择"}`}</span>
          </div>
        </section>

        <route_planner_panel.view
          catalog={catalog}
          state={state}
          outcome={outcome}
          place_items={place_items}
          dispatch={dispatch}
          on_reset={() => {
            set_search_input("");
            dispatch({ type: "reset_query" });
          }}
        />

        <road_closure_panel.view
          catalog={catalog}
          state={state}
          road_items={road_items}
          dispatch={dispatch}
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
      .then((engine) => { if (active) set_load_state({ tag: "ready", engine }); })
      .catch((err: unknown) => {
        if (active) set_load_state({ tag: "failed", message: err instanceof Error ? err.message : String(err) });
      });
    return () => { active = false; };
  }, []);

  if (load_state.tag === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#546a62]">
        正在加载校园导航 WebAssembly 引擎…
      </div>
    );
  }
  if (load_state.tag === "failed") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-[#e5c9c8] bg-white p-6 text-sm text-[#7f2422] shadow-sm">
          <h1 className="text-base font-semibold">无法初始化导航引擎</h1>
          <p className="mt-2 leading-relaxed">{load_state.message}</p>
        </div>
      </div>
    );
  }
  return <navigation_workspace.view engine={load_state.engine} />;
}

export const app_root = { view: render_app };
