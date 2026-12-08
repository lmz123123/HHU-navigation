// 应用全局状态：保存起终点、途经点、出行策略、封路表以及当前面板和弹窗状态。

use crate::ffi::{MAX_WAYPOINTS, PlanParams, PlannedRoute};
use crate::map::CampusMap;
use itertools::Itertools;

#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub enum PanelTab { #[default] Plan, Closure }

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Picker { Start, End, Waypoint(u32), AddWaypoint, Road }

#[derive(Clone, Copy)]
pub enum MapPopup { Place(u32, [f32; 2]), Road(usize, [f32; 2]) }

#[derive(Clone, Debug, Default)]
pub enum RouteState { #[default] Idle, Unreachable, Ready(PlannedRoute) }

#[derive(Default)]
pub struct AppState {
    pub map: CampusMap,
    pub active_tab: PanelTab,
    pub panel_open: bool,
    pub show_labels: bool,
    pub show_roads: bool,
    pub start_place: Option<u32>,
    pub end_place: Option<u32>,
    pub waypoints: Vec<u32>,
    pub is_bike: bool,
    pub prefer_smooth: bool,
    pub optimize_order: bool,
    pub closed_edges: Vec<(u32, u32)>,
    pub selected_road_index: usize,
    pub active_picker: Option<Picker>,
    pub search_query: String,
    pub active_popup: Option<MapPopup>,
    pub route_state: RouteState,
    pub should_focus_route: bool,
    pub should_reset_viewport: bool,
}

impl AppState {
    pub fn new() -> Self {
        Self { panel_open: true, show_labels: true, show_roads: true, ..Default::default() }
    }

    pub fn highlighted_road_index(&self) -> Option<usize> {
        (self.active_tab == PanelTab::Closure || matches!(self.active_popup, Some(MapPopup::Road(..))))
            .then_some(self.selected_road_index)
    }

    pub fn active_route(&self) -> Option<&PlannedRoute> {
        match &self.route_state { RouteState::Ready(route) => Some(route), _ => None }
    }

    // 有规划结果时按优化后的途经顺序展示，否则按用户添加顺序。
    pub fn display_waypoints(&self) -> &[u32] {
        match &self.route_state { RouteState::Ready(route) => &route.ordered_waypoints, _ => &self.waypoints }
    }

    // 起终点都选好后重新调用规划，任一缺失则回到空闲态。
    pub fn recompute_route(&mut self) {
        self.route_state = match self.start_place.zip(self.end_place) {
            None => RouteState::Idle,
            Some((start, end)) => match self.map.plan(
                &PlanParams { start, end, is_bike: self.is_bike, prefer_smooth: self.prefer_smooth, optimize_order: self.optimize_order },
                &self.waypoints,
                &self.closed_edges,
            ) {
                Some(route) => RouteState::Ready(route),
                None => RouteState::Unreachable,
            },
        };
    }

    // 设起终点时把同地点从途经点里剔除，保证停靠点互不重复。
    pub fn set_endpoint(&mut self, is_start: bool, place_id: Option<u32>) {
        *(if is_start { &mut self.start_place } else { &mut self.end_place }) = place_id;
        if let Some(endpoint_id) = place_id {
            self.waypoints.retain(|&waypoint_id| waypoint_id != endpoint_id);
        }
        (self.active_picker, self.search_query) = (None, String::new());
        self.recompute_route();
    }

    // 统一去重、排除起终点并截断到途经点上限，再触发重算。
    pub fn set_waypoints(&mut self, next_waypoints: Vec<u32>) {
        self.waypoints = next_waypoints.into_iter()
            .filter(|&place_id| self.start_place != Some(place_id) && self.end_place != Some(place_id))
            .unique()
            .take(MAX_WAYPOINTS)
            .collect();
        (self.active_picker, self.search_query) = (None, String::new());
        self.recompute_route();
    }

    pub fn is_edge_closed(&self, from: u32, to: u32) -> bool {
        self.closed_edges.contains(&(from, to))
    }

    pub fn select_road(&mut self, road_index: usize, popup_anchor: Option<[f32; 2]>) {
        (self.selected_road_index, self.active_picker) = (road_index, None);
        self.search_query.clear();
        if let Some(map_point) = popup_anchor {
            self.active_popup = Some(MapPopup::Road(road_index, map_point));
        } else if matches!(self.active_popup, Some(MapPopup::Road(previous_index, _)) if previous_index != road_index) {
            self.active_popup = None;
        }
    }

    // 批量开启或解除指定有向边封路，保持列表有序后重算路线。
    pub fn set_edges_closed(&mut self, edges: &[(u32, u32)], is_closed: bool) {
        self.closed_edges.retain(|edge| !edges.contains(edge));
        if is_closed {
            self.closed_edges.extend_from_slice(edges);
            self.closed_edges.sort();
        }
        self.recompute_route();
    }

    pub fn toggle_picker(&mut self, picker: Picker) {
        self.active_picker = (self.active_picker != Some(picker)).then_some(picker);
        self.search_query.clear();
    }
}
