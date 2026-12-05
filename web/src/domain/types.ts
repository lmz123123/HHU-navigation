declare const brand_tag: unique symbol;

type branded<base, tag extends string> = base & { readonly [brand_tag]: tag };

export type place_id = branded<number, "place_id">;
export type road_id = branded<number, "road_id">;
export type centimeters = branded<number, "centimeters">;
export type seconds = branded<number, "seconds">;
export type minutes = branded<number, "minutes">;

export type road_class = "minor_path" | "main_avenue";
export type road_surface = "level" | "stairs";
export type travel_mode = "walk" | "bike";
export type route_preference = "shortest_distance" | "accessible_smooth";
export type waypoint_order = "fixed" | "optimal";
export type pick_target = "start" | "end" | "waypoint";
export type closure_direction = "both" | "forward" | "reverse";

export type directed_edge = {
  readonly from: place_id;
  readonly to: place_id;
};

export type place_info = {
  readonly id: place_id;
  readonly name: string;
  readonly stop_minutes: minutes;
  readonly is_junction: boolean;
  readonly entrances: readonly place_id[];
};

export type road_info = {
  readonly id: road_id;
  readonly from: place_id;
  readonly to: place_id;
  readonly distance: centimeters;
  readonly road_class: road_class;
  readonly surface: road_surface;
  readonly fixed_delay: seconds;
};

export type campus_catalog = {
  readonly places: readonly place_info[];
  readonly roads: readonly road_info[];
};

export type route_segment = {
  readonly from: place_id;
  readonly to: place_id;
  readonly road: road_id;
  readonly distance: centimeters;
  readonly travel_time: seconds;
};

export type planned_route = {
  readonly total_distance: centimeters;
  readonly travel_time: seconds;
  readonly waypoint_stop_time: minutes;
  readonly ordered_waypoints: readonly place_id[];
  readonly segments: readonly route_segment[];
};

export type expected<t, e> =
  | { readonly tag: "ok"; readonly value: t }
  | { readonly tag: "err"; readonly error: e };

export type plan_failure =
  | "unreachable"
  | "invalid_input"
  | "too_many_waypoints"
  | "duplicate_waypoint"
  | "waypoint_matches_endpoint";

export type plan_outcome = expected<planned_route, plan_failure>;

export type plan_request = {
  readonly start: place_id;
  readonly end: place_id;
  readonly waypoints: readonly place_id[];
  readonly travel_mode: travel_mode;
  readonly preference: route_preference;
  readonly waypoint_order: waypoint_order;
  readonly closures: readonly directed_edge[];
};

export const max_waypoint_count = 5;
