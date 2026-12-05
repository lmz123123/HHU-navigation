import { AlertCircle, ArrowUpDown, Bike, Footprints, RotateCcw } from "lucide-react";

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
  { value: "walk", label: "步行", icon: <Footprints className="h-3.5 w-3.5" /> },
  { value: "bike", label: "骑行", icon: <Bike className="h-3.5 w-3.5" /> },
];
const preference_choices: readonly toggle_choice<route_preference>[] = [
  { value: "shortest_distance", label: "距离最短" },
  { value: "accessible_smooth", label: "无台阶平缓" },
];
const waypoint_order_choices: readonly toggle_choice<waypoint_order>[] = [
  { value: "fixed", label: "按顺序" },
  { value: "optimal", label: "自动最优" },
];

function render_route_planner_panel(props: {
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly outcome: plan_outcome | null;
  readonly place_items: readonly combobox_item<place_id>[];
  readonly dispatch: (action: navigation_action) => void;
  readonly on_reset: () => void;
}) {
  const { catalog, state, outcome, dispatch } = props;
  const has_endpoints = state.start !== null || state.end !== null;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3">
        <div className="flex items-center gap-2.5">
          <div className="flex flex-col items-center gap-1 self-stretch py-2.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" />
            <span className="w-px flex-1 border-l border-dashed border-slate-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-rose-500/20" />
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <searchable_combobox.single
              label="起点"
              placeholder="起点"
              items={props.place_items}
              selected={state.start}
              on_select={(place) => dispatch({ type: "set_start", place })}
              allow_clear
              hide_label
            />
            <searchable_combobox.single
              label="终点"
              placeholder="终点"
              items={props.place_items}
              selected={state.end}
              on_select={(place) => dispatch({ type: "set_end", place })}
              allow_clear
              hide_label
            />
          </div>

          <button
            type="button"
            title="交换起终点"
            aria-label="交换起终点"
            disabled={!has_endpoints}
            onClick={() => dispatch({ type: "swap_endpoints" })}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <segmented_toggle.view
          label="出行方式"
          value={state.travel_mode}
          choices={travel_mode_choices}
          on_change={(travel_mode) => dispatch({ type: "set_travel_mode", travel_mode })}
          full_width
          hide_label
        />
        <segmented_toggle.view
          label="路线偏好"
          value={state.preference}
          choices={preference_choices}
          on_change={(preference) => dispatch({ type: "set_preference", preference })}
        />
        {state.waypoints.length > 1 && (
          <segmented_toggle.view
            label="途经顺序"
            value={state.waypoint_order}
            choices={waypoint_order_choices}
            on_change={(waypoint_order) => dispatch({ type: "set_waypoint_order", waypoint_order })}
          />
        )}
      </div>

      <searchable_combobox.multi
        label={`途经点（${state.waypoints.length}/5）`}
        placeholder="添加途经点"
        items={props.place_items}
        selected_ids={state.waypoints}
        on_change={(waypoints) => dispatch({ type: "set_waypoints", waypoints })}
      />

      {outcome !== null && outcome.tag === "err" && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs leading-relaxed text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <span>{format_plan_failure(outcome.error)}</span>
        </div>
      )}

      {outcome !== null && outcome.tag === "ok" && state.start !== null && state.end !== null && (
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-medium text-slate-600" role="status" aria-live="polite">
              {[state.start, ...outcome.value.ordered_waypoints, state.end]
                .map((id) => place_name_of(catalog, id))
                .join(" → ")}
            </p>
            <button
              type="button"
              onClick={props.on_reset}
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            >
              <RotateCcw className="h-3 w-3" />
              清除
            </button>
          </div>
          <route_result_card.view
            catalog={catalog}
            route={outcome.value}
            travel_mode={state.travel_mode}
          />
        </div>
      )}
    </div>
  );
}

export const route_planner_panel = { view: render_route_planner_panel };
