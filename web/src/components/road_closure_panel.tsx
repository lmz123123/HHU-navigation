import { Button, Card, Flex, Segmented, Select, Tag, Typography } from "antd";
import { Ban, CheckCircle2, RotateCcw } from "lucide-react";

import { format_closure_edge, format_distance, format_road_label, format_road_spec, place_name_of } from "../domain/format";
import { has_closure, type navigation_action, type navigation_state } from "../domain/state";
import type { campus_catalog, closure_direction, road_id } from "../domain/types";
import type { select_option } from "./route_planner_panel";

function render_road_closure_panel(props: {
  readonly catalog: campus_catalog;
  readonly state: navigation_state;
  readonly road_options: readonly select_option<road_id>[];
  readonly dispatch: (action: navigation_action) => void;
}) {
  const { catalog, state, dispatch } = props;
  const road = catalog.roads[state.selected_road]!;
  const fwd = has_closure(state.closures, road.from, road.to);
  const rev = has_closure(state.closures, road.to, road.from);

  return (
    <Flex vertical gap={12}>
      <Select<road_id> showSearch placeholder="搜索路段" optionFilterProp="label" options={[...props.road_options]} value={road.id} onChange={(road_id) => dispatch({ type: "select_road", road_id, toggle_highlight: false })} style={{ width: "100%" }} />

      <Card size="small" style={{ background: "#f8fafc" }}>
        <Flex vertical gap={10}>
          <Flex justify="space-between" align="start" gap={8}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{format_road_label(road, catalog)}</div>
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>{`${format_distance(road.distance)} · ${format_road_spec(road, true)}`}</Typography.Text>
            </div>
            <Tag color={fwd || rev ? "error" : "success"} style={{ margin: 0 }}>
              {fwd && rev ? "双向封闭" : fwd || rev ? "单向封闭" : "正常通行"}
            </Tag>
          </Flex>

          <Segmented<closure_direction>
            block
            size="small"
            value={state.closure_direction}
            onChange={(direction) => dispatch({ type: "set_closure_direction", direction })}
            options={[{ value: "both", label: "双向" }, { value: "forward", label: `${place_name_of(catalog, road.from)} →` }, { value: "reverse", label: `${place_name_of(catalog, road.to)} →` }]}
          />

          <Flex gap={8}>
            <Button danger block icon={<Ban size={13} />} onClick={() => dispatch({ type: "apply_road_closure", road, close: true })}>封闭</Button>
            <Button block icon={<CheckCircle2 size={13} />} onClick={() => dispatch({ type: "apply_road_closure", road, close: false })}>恢复</Button>
          </Flex>

          {state.road_feedback && <Typography.Text style={{ fontSize: 12, color: "#0f766e" }}>{state.road_feedback}</Typography.Text>}
        </Flex>
      </Card>

      {state.closures.length > 0 && (
        <Flex vertical gap={8}>
          <Flex justify="space-between" align="center">
            <Typography.Text strong style={{ fontSize: 12 }}>{`已封闭（${state.closures.length}）`}</Typography.Text>
            <Button size="small" type="text" icon={<RotateCcw size={12} />} onClick={() => dispatch({ type: "reopen_all_roads" })}>恢复全部</Button>
          </Flex>
          <Flex wrap gap={6}>
            {state.closures.map((edge) => (
              <Tag key={`${edge.from}_${edge.to}`} color="error" closable onClose={() => dispatch({ type: "remove_closure_edge", edge })} style={{ margin: 0 }}>
                {format_closure_edge(edge, catalog)}
              </Tag>
            ))}
          </Flex>
        </Flex>
      )}
    </Flex>
  );
}

export const road_closure_panel = { view: render_road_closure_panel };
