import { RotateCcw, Route } from "lucide-react";

import { format_plan_failure, place_name_of } from "../domain/format";
import type { navigation_action, navigation_state } from "../domain/state";
import type {
  campus_catalog,
  place_id,
  plan_outcome,
  route_preference,
  travel_mode,
  waypoint_order,
} from "../domain/types";
import { route_result_card } from "./route_result_card";
import { searchable_combobox, type combobox_item } from "./searchable_combobox";
import { segmented_toggle, type toggle_choice } from "./segmented_toggle";

const travel_mode_choices: readonly toggle_choice<travel_mode>[] = [
  { value: "walk", label: "步行" },
  { value: "bike", label: "骑行（仅大路）" },
];
const preference_choices: readonly toggle_choice<route_preference>[] = [
  { value: "shortest_distance", label: "距离最短" },
  { value: "accessible_smooth", label: "平缓好走" },
];
const waypoint_order_choices: readonly toggle_choice<waypoint_order>[] = [
  { value: "fixed", label: "按添加顺序" },
  { value: "optimal", label: "自动排序" },
];

function compute_status_text(
  catalog: campus_catalog,
  state: navigation_state,
  outcome: plan_outcome | null,
): string {
  if (outcome === null) return "选择起点和终点后可查询路线。";
  if (outcome.tag === "err") return format_plan_failure(outcome.error);
  if (state.start === null || state.end === null) return "选择起点和终点后可查询路线。";
  return [state.start, ...outcome.value.ordered_waypoints, state.end]
    .map((id) => place_name_of(catalog, id))
    .join(" → ");
}

function render_route_planner_panel(props: {
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly outcome: plan_outcome | null;
  readonly place_items: readonly combobox_item<place_id>[];
  readonly dispatch: (action: navigation_action) => void;
  readonly on_reset: () => void;
}) {
  const { catalog, state, outcome, dispatch } = props;
  const can_query = state.start !== null && state.end !== null;

  return (
    <section className="nav_card">
      <h2 className="text-[21px] font-semibold leading-snug text-[#1e302d]">路线规划</h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <searchable_combobox.single
          label="起点"
          placeholder="搜索或选择起点"
          items={props.place_items}
          selected={state.start}
          on_select={(place) => dispatch({ type: "set_start", place })}
          allow_clear
        />
        <searchable_combobox.single
          label="终点"
          placeholder="搜索或选择终点"
          items={props.place_items}
          selected={state.end}
          on_select={(place) => dispatch({ type: "set_end", place })}
          allow_clear
        />
      </div>

      <segmented_toggle.view
        label="出行方式"
        value={state.travel_mode}
        choices={travel_mode_choices}
        on_change={(travel_mode) => dispatch({ type: "set_travel_mode", travel_mode })}
      />
      <segmented_toggle.view
        label="路线偏好"
        value={state.preference}
        choices={preference_choices}
        on_change={(preference) => dispatch({ type: "set_preference", preference })}
      />
      <segmented_toggle.view
        label="途经顺序"
        value={state.waypoint_order}
        choices={waypoint_order_choices}
        on_change={(waypoint_order) => dispatch({ type: "set_waypoint_order", waypoint_order })}
      />

      <searchable_combobox.multi
        label="途经点（最多 5 个）"
        placeholder="输入地点名称筛选并添加途经点"
        items={props.place_items}
        selected_ids={state.waypoints}
        on_change={(waypoints) => dispatch({ type: "set_waypoints", waypoints })}
      />

      <div className="flex gap-2">
        <button
          type="button"
          disabled={!can_query}
          onClick={() => dispatch({ type: "activate_query" })}
          className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#22644f] px-4 text-sm font-semibold text-white transition hover:bg-[#1a5240] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Route className="h-4 w-4" />
          查询路线
        </button>
        <button
          type="button"
          disabled={!state.query_active}
          onClick={props.on_reset}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[10px] border border-[#cfd8d0] bg-white px-4 text-sm font-medium text-[#586d63] transition hover:bg-[#f2f6f1] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RotateCcw className="h-4 w-4" />
          重置
        </button>
      </div>

      <p role="status" aria-live="polite" className="text-[13px] leading-relaxed text-[#546a62]">
        {compute_status_text(catalog, state, outcome)}
      </p>

      {outcome !== null && outcome.tag === "ok" && (
        <route_result_card.view
          catalog={catalog}
          route={outcome.value}
          travel_mode={state.travel_mode}
        />
      )}
    </section>
  );
}

export const route_planner_panel = { view: render_route_planner_panel };
