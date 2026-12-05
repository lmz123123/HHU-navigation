import { Ban, CheckCircle2, RotateCcw, X } from "lucide-react";

import {
  format_closure_edge,
  format_distance,
  format_road_label,
  format_road_spec,
  place_name_of,
} from "../domain/format";
import { has_closure, type navigation_action, type navigation_state } from "../domain/state";
import type { campus_catalog, closure_direction, road_id } from "../domain/types";
import { searchable_combobox, type combobox_item } from "./searchable_combobox";
import { segmented_toggle, type toggle_choice } from "./segmented_toggle";

function render_road_closure_panel(props: {
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly road_items: readonly combobox_item<road_id>[];
  readonly dispatch: (action: navigation_action) => void;
}) {
  const { catalog, state, dispatch } = props;
  const selected_road = catalog.roads[state.selected_road]!;
  const from_name = place_name_of(catalog, selected_road.from);
  const to_name = place_name_of(catalog, selected_road.to);
  const fwd_closed = has_closure(state.closures, selected_road.from, selected_road.to);
  const rev_closed = has_closure(state.closures, selected_road.to, selected_road.from);

  const direction_choices: readonly toggle_choice<closure_direction>[] = [
    { value: "both", label: "双向" },
    { value: "forward", label: `${from_name} →` },
    { value: "reverse", label: `${to_name} →` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <searchable_combobox.single
        label="选择路段"
        placeholder="搜索路段"
        items={props.road_items}
        selected={selected_road.id}
        on_select={(road_id) => {
          if (road_id !== null) dispatch({ type: "select_road", road_id, toggle_highlight: false });
        }}
      />

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-slate-900">
              {format_road_label(selected_road, catalog)}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              <span>{format_distance(selected_road.distance)}</span>
              <span>·</span>
              <span>{format_road_spec(selected_road, true)}</span>
            </div>
          </div>
          <span
            className={[
              "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
              fwd_closed || rev_closed
                ? "bg-rose-100 text-rose-700"
                : "bg-emerald-100 text-emerald-700",
            ].join(" ")}
          >
            {fwd_closed && rev_closed ? "双向封闭" : fwd_closed || rev_closed ? "单向封闭" : "正常通行"}
          </span>
        </div>

        <div className="mt-3">
          <segmented_toggle.view
            label="管制方向"
            value={state.closure_direction}
            choices={direction_choices}
            on_change={(direction) => dispatch({ type: "set_closure_direction", direction })}
            full_width
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => dispatch({ type: "apply_road_closure", road: selected_road, close: true })}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 transition hover:border-rose-300 hover:bg-rose-50"
          >
            <Ban className="h-3.5 w-3.5" />
            封闭所选方向
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: "apply_road_closure", road: selected_road, close: false })}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            恢复所选方向
          </button>
        </div>

        {state.road_feedback.length > 0 && (
          <p role="status" aria-live="polite" className="mt-2.5 text-xs font-medium text-teal-700">
            {state.road_feedback}
          </p>
        )}
      </div>

      {state.closures.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              {`已封闭（${state.closures.length}）`}
            </span>
            <button
              type="button"
              onClick={() => dispatch({ type: "reopen_all_roads" })}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
              恢复全部
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            {state.closures.map((edge) => (
              <div
                key={`${edge.from}_${edge.to}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-rose-100 bg-rose-50/70 px-3 py-2 text-xs text-rose-800"
              >
                <span className="truncate font-medium">{format_closure_edge(edge, catalog)}</span>
                <button
                  type="button"
                  aria-label={`恢复 ${format_closure_edge(edge, catalog)}`}
                  onClick={() => dispatch({ type: "remove_closure_edge", edge })}
                  className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export const road_closure_panel = { view: render_road_closure_panel };
