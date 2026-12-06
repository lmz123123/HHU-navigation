import { Card, Collapse, Flex, Tag, Timeline, Typography } from "antd";
import { Clock, Coffee, Navigation } from "lucide-react";

import { format_distance, format_duration, format_road_spec, place_name_of, total_trip_seconds } from "../domain/format";
import type { campus_catalog, planned_route, travel_mode } from "../domain/types";

function render_route_result_card(props: { readonly catalog: campus_catalog; readonly route: planned_route; readonly travel_mode: travel_mode }) {
  const { catalog, route } = props;
  return (
    <Flex vertical gap={12}>
      <Card size="small" style={{ borderColor: "#99f6e4", background: "linear-gradient(135deg,#f0fdfa,#fff)" }}>
        <Flex justify="space-between" align="baseline" gap={8}>
          <Flex align="baseline" gap={6}>
            <Typography.Title level={3} style={{ margin: 0 }}>{format_duration(total_trip_seconds(route.travel_time, route.waypoint_stop_time))}</Typography.Title>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{props.travel_mode === "walk" ? "步行" : "骑行"}</Typography.Text>
          </Flex>
          <Tag icon={<Navigation size={11} />} color="blue" style={{ margin: 0 }}>{format_distance(route.total_distance)}</Tag>
        </Flex>
        {route.waypoint_stop_time > 0 && (
          <Flex gap={12} style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #ccfbf1", fontSize: 12, color: "#64748b" }}>
            <Flex align="center" gap={4}><Clock size={12} /><span>{`在途 ${format_duration(route.travel_time)}`}</span></Flex>
            <Flex align="center" gap={4} style={{ color: "#b45309" }}><Coffee size={12} /><span>{`停留 ${route.waypoint_stop_time} 分钟`}</span></Flex>
          </Flex>
        )}
      </Card>

      {route.segments.length === 0 ? (
        <Typography.Text type="secondary" style={{ textAlign: "center", fontSize: 12 }}>已在目的地</Typography.Text>
      ) : (
        <Collapse
          size="small"
          defaultActiveKey={["steps"]}
          items={[{
            key: "steps",
            label: `路线明细（${route.segments.length} 段）`,
            children: (
              <Timeline
                style={{ marginTop: 8 }}
                items={route.segments.map((seg) => {
                  const road = catalog.roads[seg.road]!;
                  return {
                    content: (
                      <div style={{ fontSize: 12 }}>
                        <div style={{ fontWeight: 500 }}>{`${place_name_of(catalog, seg.from)} → ${place_name_of(catalog, seg.to)}`}</div>
                        <Typography.Text type={road.surface === "stairs" ? "warning" : "secondary"} style={{ fontSize: 11 }}>
                          {`${format_distance(seg.distance)} · ${format_duration(seg.travel_time)} · ${format_road_spec(road, false)}`}
                        </Typography.Text>
                      </div>
                    ),
                  };
                })}
              />
            ),
          }]}
        />
      )}
    </Flex>
  );
}

export const route_result_card = { view: render_route_result_card };
