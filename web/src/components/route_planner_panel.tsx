import { Alert, Button, Flex, Segmented, Select, Switch, Tag, Tooltip, Typography } from "antd";
import { ArrowUpDown, Bike, Footprints, Plus, Sparkles, X } from "lucide-react";
import { useState } from "react";

import { format_closure_edge, format_plan_failure } from "../domain/format";
import type { navigation_action, navigation_state } from "../domain/state";
import { max_waypoint_count, type campus_catalog, type place_id, type plan_outcome, type travel_mode } from "../domain/types";
import { route_result_card } from "./route_result_card";

export type select_option<t extends number> = { readonly value: t; readonly label: string };

const dot_style = (bg: string) => ({
  width: 10, height: 10, flexShrink: 0, borderRadius: "50%", background: bg, boxShadow: `0 0 0 3px ${bg}26`,
});

function render_route_planner_panel(props: {
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly outcome: plan_outcome | null;
  readonly place_options: readonly select_option<place_id>[];
  readonly dispatch: (action: navigation_action) => void;
  readonly on_focus_route: () => void;
  readonly on_open_closures: () => void;
  readonly on_reset: () => void;
}) {
  const { catalog, state, outcome, dispatch } = props;
  const [adding_wp, set_adding_wp] = useState(false);
  const opts = [...props.place_options];
  const can_add_wp = state.waypoints.length < max_waypoint_count;

  const update_waypoint = (index: number, next: place_id | undefined) => {
    const copy = [...state.waypoints];
    if (next === undefined) copy.splice(index, 1);
    else copy[index] = next;
    dispatch({ type: "set_waypoints", waypoints: copy });
  };

  return (
    <Flex vertical gap={12}>
      <Flex align="center" gap={8}>
        <Segmented<travel_mode>
          block
          value={state.travel_mode}
          onChange={(travel_mode) => dispatch({ type: "set_travel_mode", travel_mode })}
          options={[
            { value: "walk", label: "步行", icon: <Footprints size={14} /> },
            { value: "bike", label: "骑行", icon: <Bike size={14} /> },
          ]}
          style={{ flex: 1 }}
        />
        <Tooltip title="避开台阶并优先大路">
          <Flex align="center" gap={5} style={{ flexShrink: 0, fontSize: 12, color: "#475569" }}>
            <span>无台阶</span>
            <Switch
              size="small"
              checked={state.preference === "accessible_smooth"}
              onChange={(checked) => dispatch({ type: "set_preference", preference: checked ? "accessible_smooth" : "shortest_distance" })}
            />
          </Flex>
        </Tooltip>
      </Flex>

      {/* 起 → 途经点 → 终 垂直连通输入区 */}
      <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 10 }}>
        <Flex align="stretch" gap={8}>
          <Flex vertical gap={8} flex={1} style={{ minWidth: 0 }}>
            <Flex align="center" gap={8}>
              <span style={dot_style("#059669")} />
              <Select<place_id> showSearch allowClear placeholder="起点" optionFilterProp="label" options={opts} value={state.start ?? undefined} onChange={(place) => dispatch({ type: "set_start", place: place ?? null })} style={{ flex: 1, minWidth: 0 }} />
            </Flex>

            {state.waypoints.map((wp, idx) => (
              <Flex key={`${wp}_${idx}`} align="center" gap={8}>
                <span style={{ width: 16, height: 16, marginLeft: -3, marginRight: -3, flexShrink: 0, borderRadius: "50%", background: "#d97706", color: "#fff", fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {idx + 1}
                </span>
                <Select<place_id> showSearch optionFilterProp="label" options={opts} value={wp} onChange={(next) => update_waypoint(idx, next)} style={{ flex: 1, minWidth: 0 }} size="small" />
                <Button size="small" type="text" icon={<X size={13} />} aria-label="移除途经点" onClick={() => update_waypoint(idx, undefined)} />
              </Flex>
            ))}

            {adding_wp && can_add_wp && (
              <Flex align="center" gap={8}>
                <span style={dot_style("#d97706")} />
                <Select<place_id>
                  autoFocus
                  defaultOpen
                  showSearch
                  placeholder="选择途经点"
                  optionFilterProp="label"
                  options={opts}
                  onChange={(wp) => {
                    dispatch({ type: "set_waypoints", waypoints: [...state.waypoints, wp] });
                    set_adding_wp(false);
                  }}
                  onBlur={() => set_adding_wp(false)}
                  style={{ flex: 1, minWidth: 0 }}
                  size="small"
                />
              </Flex>
            )}

            <Flex align="center" gap={8}>
              <span style={dot_style("#dc2626")} />
              <Select<place_id> showSearch allowClear placeholder="终点" optionFilterProp="label" options={opts} value={state.end ?? undefined} onChange={(place) => dispatch({ type: "set_end", place: place ?? null })} style={{ flex: 1, minWidth: 0 }} />
            </Flex>
          </Flex>

          <Flex vertical justify="center">
            <Tooltip title="交换起终点">
              <Button icon={<ArrowUpDown size={14} />} aria-label="交换起终点" disabled={state.start === null && state.end === null} onClick={() => dispatch({ type: "swap_endpoints" })} />
            </Tooltip>
          </Flex>
        </Flex>

        <Flex justify="space-between" align="center" style={{ marginTop: 8, paddingTop: 6, borderTop: "1px dashed #e2e8f0" }}>
          <Flex align="center" gap={4}>
            <Button size="small" type="link" icon={<Plus size={13} />} disabled={!can_add_wp} onClick={() => set_adding_wp(true)} style={{ paddingInline: 2 }}>
              {`途经点（${state.waypoints.length}/${max_waypoint_count}）`}
            </Button>
            {(state.start !== null || state.end !== null || state.waypoints.length > 0) && (
              <Button
                size="small"
                type="text"
                onClick={() => {
                  props.on_reset();
                  if (state.waypoints.length > 0) dispatch({ type: "set_waypoints", waypoints: [] });
                }}
                style={{ fontSize: 12, color: "#64748b", paddingInline: 4 }}
              >
                清空
              </Button>
            )}
          </Flex>
          {state.waypoints.length > 1 && (
            <Flex align="center" gap={4} style={{ fontSize: 12, color: "#475569" }}>
              <Sparkles size={12} color="#d97706" />
              <span>自动最优</span>
              <Switch
                size="small"
                checked={state.waypoint_order === "optimal"}
                onChange={(checked) => dispatch({ type: "set_waypoint_order", waypoint_order: checked ? "optimal" : "fixed" })}
              />
            </Flex>
          )}
        </Flex>
      </div>

      {state.closures.length > 0 && (
        <Flex vertical gap={6} style={{ background: "#fff1f2", border: "1px solid #fecdd3", borderRadius: 10, padding: "8px 10px" }}>
          <Flex justify="space-between" align="center">
            <Typography.Text style={{ fontSize: 12, fontWeight: 600, color: "#be123c" }}>{`当前封路（${state.closures.length}）`}</Typography.Text>
            <Button size="small" type="link" danger onClick={props.on_open_closures} style={{ padding: 0, height: "auto", fontSize: 12 }}>管理</Button>
          </Flex>
          <Flex vertical gap={4}>
            {state.closures.map((edge) => {
              const label = format_closure_edge(edge, catalog);
              return (
                <Tag
                  key={`${edge.from}_${edge.to}`}
                  color="error"
                  closable
                  onClose={() => dispatch({ type: "remove_closure_edge", edge })}
                  style={{ margin: 0, fontSize: 11, width: "100%", justifyContent: "space-between" }}
                >
                  <span title={label} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
                    {label}
                  </span>
                </Tag>
              );
            })}
          </Flex>
        </Flex>
      )}

      {outcome?.tag === "err" && <Alert type="error" showIcon title={format_plan_failure(outcome.error)} />}

      {outcome?.tag === "ok" && state.start !== null && state.end !== null && (
        <route_result_card.view
          catalog={catalog}
          start={state.start}
          end={state.end}
          route={outcome.value}
          travel_mode={state.travel_mode}
          on_focus_route={props.on_focus_route}
          on_reset={props.on_reset}
        />
      )}
    </Flex>
  );
}

export const route_planner_panel = { view: render_route_planner_panel };
