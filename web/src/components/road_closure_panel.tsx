import { Button, Card, Flex, Radio, Select, Tag, Typography } from "antd";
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
  const from_name = place_name_of(catalog, road.from);
  const to_name = place_name_of(catalog, road.to);
  const fwd = has_closure(state.closures, road.from, road.to);
  const rev = has_closure(state.closures, road.to, road.from);

  const dir_options: readonly { readonly value: closure_direction; readonly label: string }[] = [
    { value: "both", label: "双向" },
    { value: "forward", label: `${from_name} → ${to_name}` },
    { value: "reverse", label: `${to_name} → ${from_name}` },
  ];

  return (
    <Flex vertical gap={12}>
      <Select<road_id>
        showSearch
        placeholder="搜索路段"
        optionFilterProp="label"
        options={[...props.road_options]}
        value={road.id}
        onChange={(road_id) => dispatch({ type: "select_road", road_id, toggle_highlight: false })}
        style={{ width: "100%" }}
      />

      <Card size="small" style={{ background: "#f8fafc" }}>
        <Flex vertical gap={10}>
          <Flex justify="space-between" align="start" gap={8}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 13, wordBreak: "break-word" }}>{format_road_label(road, catalog)}</div>
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>{`${format_distance(road.distance)} · ${format_road_spec(road, true)}`}</Typography.Text>
            </div>
            <Tag color={fwd || rev ? "error" : "success"} style={{ margin: 0, flexShrink: 0 }}>
              {fwd && rev ? "双向封闭" : fwd || rev ? "单向封闭" : "正常通行"}
            </Tag>
          </Flex>

          <Radio.Group
            value={state.closure_direction}
            onChange={(e) => dispatch({ type: "set_closure_direction", direction: e.target.value as closure_direction })}
            style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}
          >
            {dir_options.map((opt) => (
              <Radio key={opt.value} value={opt.value} style={{ margin: 0, minWidth: 0 }}>
                <Typography.Text ellipsis={{ tooltip: opt.label }} style={{ fontSize: 12, maxWidth: 235, display: "block" }}>
                  {opt.label}
                </Typography.Text>
              </Radio>
            ))}
          </Radio.Group>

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
          <Flex vertical gap={6}>
            {state.closures.map((edge) => {
              const label = format_closure_edge(edge, catalog);
              return (
                <Tag
                  key={`${edge.from}_${edge.to}`}
                  color="error"
                  closable
                  onClose={() => dispatch({ type: "remove_closure_edge", edge })}
                  style={{ margin: 0, width: "100%", justifyContent: "space-between", padding: "3px 8px" }}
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
    </Flex>
  );
}

export const road_closure_panel = { view: render_road_closure_panel };
