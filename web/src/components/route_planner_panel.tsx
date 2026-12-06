import { Alert, Button, Card, Divider, Flex, Segmented, Select, Typography } from "antd";
import { ArrowUpDown, Bike, Footprints, RotateCcw } from "lucide-react";

import { format_plan_failure, place_name_of } from "../domain/format";
import type { navigation_action, navigation_state } from "../domain/state";
import type { campus_catalog, place_id, plan_outcome, route_preference, travel_mode, waypoint_order } from "../domain/types";
import { route_result_card } from "./route_result_card";

export type select_option<t extends number> = { readonly value: t; readonly label: string };

function render_route_planner_panel(props: {
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly outcome: plan_outcome | null;
  readonly place_options: readonly select_option<place_id>[];
  readonly dispatch: (action: navigation_action) => void;
  readonly on_reset: () => void;
}) {
  const { catalog, state, outcome, dispatch } = props;
  const opts = [...props.place_options];

  return (
    <Flex vertical gap={12}>
      <Card size="small" style={{ background: "#f8fafc" }}>
        <Flex align="center" gap={8}>
          <Flex vertical align="center" justify="space-between" style={{ height: 48 }} aria-hidden>
            <span style={{ width: 9, height: 9, flexShrink: 0, borderRadius: "50%", background: "#10b981" }} />
            <span style={{ width: 1, flex: 1, borderLeft: "1px dashed #cbd5e1", margin: "3px 0" }} />
            <span style={{ width: 9, height: 9, flexShrink: 0, borderRadius: "50%", background: "#f43f5e" }} />
          </Flex>
          <Flex vertical gap={8} flex={1} style={{ minWidth: 0 }}>
            <Select<place_id> showSearch allowClear placeholder="起点" optionFilterProp="label" options={opts} value={state.start ?? undefined} onChange={(place) => dispatch({ type: "set_start", place: place ?? null })} style={{ width: "100%" }} />
            <Select<place_id> showSearch allowClear placeholder="终点" optionFilterProp="label" options={opts} value={state.end ?? undefined} onChange={(place) => dispatch({ type: "set_end", place: place ?? null })} style={{ width: "100%" }} />
          </Flex>
          <Button icon={<ArrowUpDown size={14} />} aria-label="交换起终点" disabled={state.start === null && state.end === null} onClick={() => dispatch({ type: "swap_endpoints" })} />
        </Flex>
      </Card>

      <Segmented<travel_mode>
        block
        value={state.travel_mode}
        onChange={(travel_mode) => dispatch({ type: "set_travel_mode", travel_mode })}
        options={[
          { value: "walk", label: "步行", icon: <Footprints size={14} /> },
          { value: "bike", label: "骑行", icon: <Bike size={14} /> },
        ]}
      />

      <Flex justify="space-between" align="center" gap={8}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>路线偏好</Typography.Text>
        <Segmented<route_preference> size="small" value={state.preference} onChange={(preference) => dispatch({ type: "set_preference", preference })} options={[{ value: "shortest_distance", label: "距离最短" }, { value: "accessible_smooth", label: "无台阶平缓" }]} />
      </Flex>

      {state.waypoints.length > 1 && (
        <Flex justify="space-between" align="center" gap={8}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>途经顺序</Typography.Text>
          <Segmented<waypoint_order> size="small" value={state.waypoint_order} onChange={(waypoint_order) => dispatch({ type: "set_waypoint_order", waypoint_order })} options={[{ value: "fixed", label: "按顺序" }, { value: "optimal", label: "自动最优" }]} />
        </Flex>
      )}

      <Select<place_id[]> mode="multiple" showSearch allowClear placeholder={`添加途经点（${state.waypoints.length}/5）`} optionFilterProp="label" options={opts} value={[...state.waypoints]} onChange={(waypoints) => dispatch({ type: "set_waypoints", waypoints })} style={{ width: "100%" }} />

      {outcome?.tag === "err" && <Alert type="error" showIcon title={format_plan_failure(outcome.error)} />}

      {outcome?.tag === "ok" && state.start !== null && state.end !== null && (
        <>
          <Divider style={{ margin: "2px 0" }} />
          <Flex justify="space-between" align="center" gap={8}>
            <Typography.Text ellipsis style={{ fontSize: 12, color: "#475569" }}>
              {[state.start, ...outcome.value.ordered_waypoints, state.end].map((id) => place_name_of(catalog, id)).join(" → ")}
            </Typography.Text>
            <Button size="small" type="text" icon={<RotateCcw size={12} />} onClick={props.on_reset}>清除</Button>
          </Flex>
          <route_result_card.view catalog={catalog} route={outcome.value} travel_mode={state.travel_mode} />
        </>
      )}
    </Flex>
  );
}

export const route_planner_panel = { view: render_route_planner_panel };
