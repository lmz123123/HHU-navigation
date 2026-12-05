import { Ban, CheckCircle2, RotateCcw } from "lucide-react";

import { format_closure_edge, format_distance, format_road_spec, place_name_of } from "../domain/format";
import type { navigation_action, navigation_state } from "../domain/state";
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
  const direction_choices: readonly toggle_choice<closure_direction>[] = [
    { value: "both", label: "双向" },
    { value: "forward", label: `${from_name} → ${to_name}` },
    { value: "reverse", label: `${to_name} → ${from_name}` },
  ];

  return (
    <section className="nav_card lg:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[21px] font-semibold text-[#1e302d]">道路设置</h2>
        <span className="text-[13px] text-[#546a62]">
          {`${format_road_spec(selected_road, true)} · ${format_distance(selected_road.distance)}`}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <searchable_combobox.single
          label="选择路段"
          placeholder="搜索路段名称"
          items={props.road_items}
          selected={selected_road.id}
          on_select={(road_id) => {
            if (road_id !== null) dispatch({ type: "select_road", road_id, toggle_highlight: false });
          }}
        />
        <div className="flex flex-col justify-end">
          <segmented_toggle.view
            label="管制方向"
            value={state.closure_direction}
            choices={direction_choices}
            on_change={(direction) => dispatch({ type: "set_closure_direction", direction })}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => dispatch({ type: "apply_road_closure", road: selected_road, close: true })}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] border border-[#a43835] bg-white px-3.5 text-sm font-medium text-[#a43835] hover:bg-[#fdf3f2]"
        >
          <Ban className="h-4 w-4" />
          封闭所选方向
        </button>
        <button
          type="button"
          onClick={() => dispatch({ type: "apply_road_closure", road: selected_road, close: false })}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] border border-[#22644f] bg-white px-3.5 text-sm font-medium text-[#22644f] hover:bg-[#eef6f2]"
        >
          <CheckCircle2 className="h-4 w-4" />
          恢复所选方向
        </button>
        <button
          type="button"
          disabled={state.closures.length === 0}
          onClick={() => dispatch({ type: "reopen_all_roads" })}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-sm font-medium text-[#546a62] hover:bg-[#f2f6f1] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RotateCcw className="h-4 w-4" />
          恢复全部封路
        </button>
      </div>

      <p className="text-[13px] text-[#546a62]">
        {state.closures.length > 0
          ? `已封闭　${state.closures.map((edge) => format_closure_edge(edge, catalog)).join("、")}`
          : "当前没有封闭道路。"}
      </p>

      {state.road_feedback.length > 0 && (
        <p role="status" aria-live="polite" className="text-[13px] font-medium text-[#22644f]">
          {state.road_feedback}
        </p>
      )}
    </section>
  );
}

export const road_closure_panel = { view: render_road_closure_panel };
