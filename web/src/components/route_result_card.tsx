import { Disclosure, DisclosureButton, DisclosurePanel } from "@headlessui/react";
import { ChevronDown, Clock, Coffee, Navigation, Route } from "lucide-react";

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
  const total_secs = total_trip_seconds(route.travel_time, route.waypoint_stop_time);

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="rounded-xl border border-teal-200/80 bg-gradient-to-br from-teal-50/90 to-white p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tracking-tight text-slate-900">
              {format_duration(total_secs)}
            </span>
            <span className="text-xs font-medium text-teal-700">
              {props.travel_mode === "walk" ? "步行" : "骑行"}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 shadow-2xs ring-1 ring-slate-200/80">
            <Navigation className="h-3 w-3 text-blue-600" />
            {format_distance(route.total_distance)}
          </span>
        </div>

        {route.waypoint_stop_time > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-teal-100 pt-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-slate-400" />
              {`在途 ${format_duration(route.travel_time)}`}
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700">
              <Coffee className="h-3 w-3 text-amber-500" />
              {`途经停留 ${route.waypoint_stop_time} 分钟`}
            </span>
          </div>
        )}
      </div>

      {route.segments.length === 0 ? (
        <p className="text-center text-xs text-slate-400">起点与终点相同，已在目的地。</p>
      ) : (
        <Disclosure defaultOpen>
          {({ open }) => (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <DisclosureButton className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <span className="inline-flex items-center gap-1.5">
                  <Route className="h-3.5 w-3.5 text-teal-600" />
                  {`路线明细（${route.segments.length} 段）`}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
                />
              </DisclosureButton>
              <DisclosurePanel className="border-t border-slate-100 px-3.5 py-2">
                <ol aria-label="路段明细" className="relative space-y-2.5 pl-4">
                  <span
                    className="absolute top-2 bottom-2 left-[5px] w-px bg-slate-200"
                    aria-hidden="true"
                  />
                  {route.segments.map((seg, idx) => {
                    const road = catalog.roads[seg.road]!;
                    return (
                      <li key={`${seg.road}_${idx}`} className="relative text-xs">
                        <span
                          className="absolute top-1.5 -left-4 h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-500 ring-1 ring-blue-200"
                          aria-hidden="true"
                        />
                        <div className="font-medium text-slate-800">
                          {`${place_name_of(catalog, seg.from)} → ${place_name_of(catalog, seg.to)}`}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          <span>{format_distance(seg.distance)}</span>
                          <span>·</span>
                          <span>{format_duration(seg.travel_time)}</span>
                          <span>·</span>
                          <span className={road.surface === "stairs" ? "text-amber-600" : ""}>
                            {format_road_spec(road, false)}
                          </span>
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
