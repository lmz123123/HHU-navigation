import { describe, expect, it } from "vitest";

import { format_distance, format_duration } from "../domain/format";
import { create_initial_state, has_closure, reduce_navigation_state } from "../domain/state";
import type { centimeters, place_id, road_id, road_info, seconds } from "../domain/types";

const pid = (n: number) => n as place_id;
const rid = (n: number) => n as road_id;

const sample_road: road_info = {
  id: rid(0),
  from: pid(0),
  to: pid(5),
  distance: 20700 as centimeters,
  road_class: "main_avenue",
  surface: "level",
  fixed_delay: 0 as seconds,
};

describe("domain state reducer and formatters", () => {
  it("formats distances and durations cleanly", () => {
    expect(format_distance(20700 as centimeters)).toBe("207 米");
    expect(format_distance(20750 as centimeters)).toBe("207.5 米");
    expect(format_duration(0 as seconds)).toBe("0 秒");
    expect(format_duration(65 as seconds)).toBe("1 分 5 秒");
    expect(format_duration(3661 as seconds)).toBe("1 小时 1 分 1 秒");
  });

  it("allows removing an unrelated waypoint even when another waypoint collides with start", () => {
    let state = create_initial_state(rid(0));
    state = reduce_navigation_state(state, { type: "set_waypoints", waypoints: [pid(4), pid(6)] }).state;
    state = reduce_navigation_state(state, { type: "set_start", place: pid(4) }).state;

    const removed = reduce_navigation_state(state, { type: "set_waypoints", waypoints: [pid(4)] });
    expect(removed.warning).toBeNull();
    expect(removed.state.waypoints).toEqual([pid(4)]);
  });

  it("enforces the 5-waypoint limit and rejects adding an endpoint as waypoint", () => {
    const state = reduce_navigation_state(create_initial_state(rid(0)), {
      type: "set_start",
      place: pid(1),
    }).state;

    const conflict = reduce_navigation_state(state, { type: "set_waypoints", waypoints: [pid(1)] });
    expect(conflict.warning).not.toBeNull();
    expect(conflict.state.waypoints).toEqual([]);

    const overflow = reduce_navigation_state(state, {
      type: "set_waypoints",
      waypoints: [2, 3, 4, 5, 6, 7].map(pid),
    });
    expect(overflow.warning).not.toBeNull();
    expect(overflow.state.waypoints).toEqual([]);
  });

  it("toggles road highlight, resets direction/feedback on road change, and preserves waypoints on reset", () => {
    let state = create_initial_state(rid(0));
    state = reduce_navigation_state(state, { type: "set_start", place: pid(0) }).state;
    state = reduce_navigation_state(state, { type: "set_end", place: pid(5) }).state;
    state = reduce_navigation_state(state, { type: "set_waypoints", waypoints: [pid(4)] }).state;
    state = reduce_navigation_state(state, { type: "activate_query" }).state;
    state = reduce_navigation_state(state, { type: "set_closure_direction", direction: "forward" }).state;
    state = reduce_navigation_state(state, { type: "apply_road_closure", road: sample_road, close: true }).state;
    expect(has_closure(state.closures, pid(0), pid(5))).toBe(true);
    expect(has_closure(state.closures, pid(5), pid(0))).toBe(false);

    /* switching road resets direction to both and clears feedback */
    state = reduce_navigation_state(state, { type: "select_road", road_id: rid(1), toggle_highlight: true }).state;
    expect(state.highlight_selected_road).toBe(true);
    expect(state.closure_direction).toBe("both");
    expect(state.road_feedback).toBe("");

    /* clicking same road again turns off highlight while keeping selected_road */
    state = reduce_navigation_state(state, { type: "select_road", road_id: rid(1), toggle_highlight: true }).state;
    expect(state.highlight_selected_road).toBe(false);
    expect(state.selected_road).toBe(rid(1));

    /* reset clears start, end, and active query while retaining waypoints and closures */
    state = reduce_navigation_state(state, { type: "reset_query" }).state;
    expect(state.start).toBeNull();
    expect(state.end).toBeNull();
    expect(state.query_active).toBe(false);
    expect(state.waypoints).toEqual([pid(4)]);
    expect(has_closure(state.closures, pid(0), pid(5))).toBe(true);

    /* swap endpoints and remove individual closure edge */
    state = reduce_navigation_state(state, { type: "set_start", place: pid(1) }).state;
    state = reduce_navigation_state(state, { type: "set_end", place: pid(2) }).state;
    state = reduce_navigation_state(state, { type: "swap_endpoints" }).state;
    expect(state.start).toBe(pid(2));
    expect(state.end).toBe(pid(1));

    state = reduce_navigation_state(state, {
      type: "remove_closure_edge",
      edge: { from: pid(0), to: pid(5) },
    }).state;
    expect(state.closures).toHaveLength(0);
  });
});
