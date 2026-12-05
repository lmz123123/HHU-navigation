import { Disclosure, DisclosureButton, DisclosurePanel } from "@headlessui/react";
import { ChevronDown, Route } from "lucide-react";

import {
  format_distance,
  format_duration,
  format_road_spec,
  place_name_of,
  total_trip_seconds,
} from "../domain/format";
import type { campus_catalog, planned_route, travel_mode } from "../domain/types";

function render_route_result_card(props: {
  readonly catalog: campus_catalog;
  readonly route: planned_route;
  readonly travel_mode: travel_mode;
}) {
  const { catalog, route } = props;
  const metrics = [
    ["路线距离", format_distance(route.total_distance)],
    [props.travel_mode === "walk" ? "步行时间" : "骑行时间", format_duration(route.travel_time)],
    ["途经停留", `${route.waypoint_stop_time} 分钟`],
    ["预计总耗时", format_duration(total_trip_seconds(route.travel_time, route.waypoint_stop_time))],
  ] as const;

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="rounded-[10px] bg-[#f2f6f1] px-3.5 py-2.5">
            <div className="text-xs text-[#546a62]">{label}</div>
            <div className="mt-0.5 text-lg font-semibold text-[#184b40]">{value}</div>
          </div>
        ))}
      </div>

      {route.segments.length === 0 ? (
        <p className="text-sm text-[#546a62]">已在目的地。</p>
      ) : (
        <Disclosure>
          {({ open }) => (
            <div className="rounded-[10px] border border-[#dce3d9] bg-white">
              <DisclosureButton className="flex w-full items-center justify-between px-3.5 py-2.5 text-sm font-medium text-[#1e302d] hover:bg-[#f6f9f6]">
                <span className="inline-flex items-center gap-2">
                  <Route className="h-4 w-4 text-[#22644f]" />
                  {`查看路段明细（${route.segments.length} 条）`}
                </span>
                <ChevronDown className={`h-4 w-4 text-[#546a62] transition-transform ${open ? "rotate-180" : ""}`} />
              </DisclosureButton>
              <DisclosurePanel className="border-t border-[#e4e9e1] px-3.5 py-1">
                <ol aria-label="路段明细" className="max-h-80 divide-y divide-[#e4e9e1] overflow-y-auto">
                  {route.segments.map((seg, idx) => {
                    const road = catalog.roads[seg.road]!;
                    return (
                      <li key={`${seg.road}_${idx}`} className="flex items-start gap-2.5 py-2.5">
                        <span className="inline-flex min-w-6 justify-center rounded-md bg-[#e9f1eb] px-1.5 py-0.5 text-xs font-semibold text-[#235945]">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#1e302d]">
                            {`${place_name_of(catalog, seg.from)} → ${place_name_of(catalog, seg.to)}`}
                          </div>
                          <div className="text-xs text-[#546a62]">
                            {`${format_distance(seg.distance)} · ${format_duration(seg.travel_time)} · ${format_road_spec(road, false)}`}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </DisclosurePanel>
            </div>
          )}
        </Disclosure>
      )}
    </div>
  );
}

export const route_result_card = { view: render_route_result_card };
