// 权威导航状态机（纯核心）：集中定义领域状态、全部业务动作 NavAction、唯一状态转移 apply() 与只读派生查询。

use super::ffi::{MAX_WAYPOINTS, PlanParams, PlannedRoute, RoutePrefs};
use super::map::CampusMap;
use itertools::Itertools;

#[derive(Clone, Debug, Default)]
pub enum RouteState {
    #[default]
    Idle,
    Unreachable,
    Ready(PlannedRoute),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Endpoint {
    Start,
    End,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum StopRole {
    Start,
    End,
    Waypoint(usize),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ClosureTarget {
    Both,
    Forward,
    Reverse,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum RoadClosure {
    Open,
    ForwardClosed,
    ReverseClosed,
    BothClosed,
}

impl RoadClosure {
    pub fn is_closed(self) -> bool {
        self != Self::Open
    }

    pub fn is_forward_closed(self) -> bool {
        matches!(self, Self::ForwardClosed | Self::BothClosed)
    }

    pub fn is_reverse_closed(self) -> bool {
        matches!(self, Self::ReverseClosed | Self::BothClosed)
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Open => "正常通行",
            Self::ForwardClosed | Self::ReverseClosed => "单向封闭",
            Self::BothClosed => "双向封闭",
        }
    }
}

// 整个应用的所有领域变更动作，UI 层只产出这些值，不直接改写状态。
#[derive(Clone, Copy)]
pub enum NavAction {
    SetPrefs(RoutePrefs),
    SetEndpoint(Endpoint, Option<u32>),
    SwapEndpoints,
    AddWaypoint(u32),
    ReplaceWaypoint { old: u32, new: u32 },
    RemoveWaypoint(u32),
    ClearEndpoints,
    ClearAllStops,
    SelectRoad(Option<usize>),
    ToggleRoadClosure(usize, ClosureTarget),
    ReopenEdge((u32, u32)),
    ClearAllClosures,
    ToggleLabels,
    ToggleRoads,
}

#[derive(Default)]
pub struct NavigationState {
    pub map: CampusMap,
    pub show_labels: bool,
    pub show_roads: bool,
    pub start_place: Option<u32>,
    pub end_place: Option<u32>,
    pub waypoints: Vec<u32>,
    pub prefs: RoutePrefs,
    pub closed_edges: Vec<(u32, u32)>,
    pub selected_road_index: Option<usize>,
    pub route_state: RouteState,
}

impl NavigationState {
    pub fn new() -> Self {
        Self { show_labels: true, show_roads: true, ..Default::default() }
    }

    pub fn endpoint(&self, endpoint: Endpoint) -> Option<u32> {
        match endpoint {
            Endpoint::Start => self.start_place,
            Endpoint::End => self.end_place,
        }
    }

    pub fn active_route(&self) -> Option<&PlannedRoute> {
        match &self.route_state {
            RouteState::Ready(route) => Some(route),
            _ => None,
        }
    }

    // 有规划结果时按优化后的途经顺序展示，否则按用户添加顺序。
    pub fn display_waypoints(&self) -> &[u32] {
        self.active_route().map_or(&self.waypoints, |route| &route.ordered_waypoints)
    }

    pub fn stop_role(&self, place_id: u32) -> Option<StopRole> {
        if self.start_place == Some(place_id) {
            Some(StopRole::Start)
        } else if self.end_place == Some(place_id) {
            Some(StopRole::End)
        } else {
            self.display_waypoints().iter().position(|&id| id == place_id).map(StopRole::Waypoint)
        }
    }

    pub fn road_closure(&self, road_index: usize) -> RoadClosure {
        let road = &self.map.roads[road_index];
        match (self.closed_edges.contains(&(road.from, road.to)), self.closed_edges.contains(&(road.to, road.from))) {
            (false, false) => RoadClosure::Open,
            (true, false) => RoadClosure::ForwardClosed,
            (false, true) => RoadClosure::ReverseClosed,
            (true, true) => RoadClosure::BothClosed,
        }
    }

    pub fn route_stop_chain(&self, route: &PlannedRoute) -> String {
        let (start, end) = (self.start_place.unwrap(), self.end_place.unwrap());
        std::iter::once(start)
            .chain(route.ordered_waypoints.iter().copied())
            .chain(std::iter::once(end))
            .map(|place_id| self.map.place_name(place_id))
            .join(" → ")
    }

    // 唯一权威状态转移入口：维护全部业务不变式并按需重算路线。
    pub fn apply(&mut self, action: NavAction) {
        match action {
            NavAction::SetPrefs(prefs) => {
                self.prefs = prefs;
                self.recompute_route();
            }
            NavAction::SetEndpoint(endpoint, place_id) => self.set_endpoint(endpoint, place_id),
            NavAction::SwapEndpoints => {
                std::mem::swap(&mut self.start_place, &mut self.end_place);
                self.recompute_route();
            }
            NavAction::AddWaypoint(place_id) => {
                self.waypoints.push(place_id);
                self.normalize_waypoints_and_recompute();
            }
            NavAction::ReplaceWaypoint { old, new } => {
                *self.waypoints.iter_mut().find(|id| **id == old).unwrap() = new;
                self.normalize_waypoints_and_recompute();
            }
            NavAction::RemoveWaypoint(place_id) => {
                self.waypoints.retain(|&id| id != place_id);
                self.recompute_route();
            }
            NavAction::ClearEndpoints => {
                (self.start_place, self.end_place, self.route_state) = (None, None, RouteState::Idle);
            }
            NavAction::ClearAllStops => {
                (self.start_place, self.end_place, self.route_state) = (None, None, RouteState::Idle);
                self.waypoints.clear();
            }
            NavAction::SelectRoad(road_index) => self.selected_road_index = road_index,
            NavAction::ToggleRoadClosure(road_index, target) => {
                let road = &self.map.roads[road_index];
                let closure = self.road_closure(road_index);
                match target {
                    ClosureTarget::Both => self.set_edges_closed(&[(road.from, road.to), (road.to, road.from)], closure != RoadClosure::BothClosed),
                    ClosureTarget::Forward => self.set_edges_closed(&[(road.from, road.to)], !closure.is_forward_closed()),
                    ClosureTarget::Reverse => self.set_edges_closed(&[(road.to, road.from)], !closure.is_reverse_closed()),
                }
            }
            NavAction::ReopenEdge(edge) => self.set_edges_closed(&[edge], false),
            NavAction::ClearAllClosures => {
                self.closed_edges.clear();
                self.recompute_route();
            }
            NavAction::ToggleLabels => self.show_labels = !self.show_labels,
            NavAction::ToggleRoads => self.show_roads = !self.show_roads,
        }
    }

    fn set_endpoint(&mut self, endpoint: Endpoint, place_id: Option<u32>) {
        match endpoint {
            Endpoint::Start => self.start_place = place_id,
            Endpoint::End => self.end_place = place_id,
        }
        if let Some(endpoint_id) = place_id {
            self.waypoints.retain(|&waypoint_id| waypoint_id != endpoint_id);
        }
        self.recompute_route();
    }

    // 统一去重、排除起终点并截断到途经点上限，再触发重算。
    fn normalize_waypoints_and_recompute(&mut self) {
        let (start, end) = (self.start_place, self.end_place);
        self.waypoints = std::mem::take(&mut self.waypoints)
            .into_iter()
            .filter(|&place_id| start != Some(place_id) && end != Some(place_id))
            .unique()
            .take(MAX_WAYPOINTS)
            .collect();
        self.recompute_route();
    }

    fn set_edges_closed(&mut self, edges: &[(u32, u32)], is_closed: bool) {
        self.closed_edges.retain(|edge| !edges.contains(edge));
        if is_closed {
            self.closed_edges.extend_from_slice(edges);
            self.closed_edges.sort();
        }
        self.recompute_route();
    }

    fn recompute_route(&mut self) {
        self.route_state = match self.start_place.zip(self.end_place) {
            None => RouteState::Idle,
            Some((start, end)) => match self.map.plan(
                &PlanParams { start, end, prefs: self.prefs },
                &self.waypoints,
                &self.closed_edges,
            ) {
                Some(route) => RouteState::Ready(route),
                None => RouteState::Unreachable,
            },
        };
    }
}
