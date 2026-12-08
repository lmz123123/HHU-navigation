// 应用全局状态：保存起终点、途经点、出行策略、封路表以及当前面板和弹窗状态。

use crate::ffi::{MAX_WAYPOINTS, PlanParams, PlannedRoute};
use crate::map::CampusMap;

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
    pub tab: PanelTab,
    pub panel_open: bool,
    pub show_labels: bool,
    pub show_roads: bool,
    pub start: Option<u32>,
    pub end: Option<u32>,
    pub waypoints: Vec<u32>,
    pub is_bike: bool,
    pub prefer_smooth: bool,
    pub optimize_order: bool,
    pub closures: Vec<(u32, u32)>,
    pub selected_road: usize,
    pub picker: Option<Picker>,
    pub query: String,
    pub popup: Option<MapPopup>,
    pub route: RouteState,
    pub pending_focus: bool,
    pub pending_reset: bool,
}

impl AppState {
    pub fn new() -> Self { Self { panel_open: true, show_labels: true, show_roads: true, ..Default::default() } }

    pub fn highlighted_road(&self) -> Option<usize> {
        (self.tab == PanelTab::Closure || matches!(self.popup, Some(MapPopup::Road(..)))).then_some(self.selected_road)
    }

    pub fn active_route(&self) -> Option<&PlannedRoute> {
        match &self.route { RouteState::Ready(r) => Some(r), _ => None }
    }

    // 有规划结果时按优化后的途经顺序展示，否则按用户添加顺序。
    pub fn display_waypoints(&self) -> &[u32] {
        match &self.route { RouteState::Ready(r) => &r.ordered_waypoints, _ => &self.waypoints }
    }

    // 起终点都选好后重新调用规划，任一缺失则回到空闲态。
    pub fn recompute(&mut self) {
        self.route = match self.start.zip(self.end) {
            None => RouteState::Idle,
            Some((start, end)) => match self.map.plan(
                &PlanParams { start, end, is_bike: self.is_bike, prefer_smooth: self.prefer_smooth, optimize_order: self.optimize_order },
                &self.waypoints,
                &self.closures,
            ) {
                Some(r) => RouteState::Ready(r),
                None => RouteState::Unreachable,
            },
        };
    }

    // 设起终点时把同地点从途经点里剔除，保证停靠点互不重复。
    pub fn set_endpoint(&mut self, is_start: bool, id: Option<u32>) {
        *(if is_start { &mut self.start } else { &mut self.end }) = id;
        if let Some(pid) = id { self.waypoints.retain(|&w| w != pid); }
        (self.picker, self.query) = (None, String::new());
        self.recompute();
    }

    // 统一去重、排除起终点并截断到途经点上限，再触发重算。
    pub fn set_waypoints(&mut self, next: Vec<u32>) {
        let mut out = Vec::new();
        for id in next {
            if !out.contains(&id) && self.start != Some(id) && self.end != Some(id) && out.len() < MAX_WAYPOINTS { out.push(id); }
        }
        (self.picker, self.query, self.waypoints) = (None, String::new(), out);
        self.recompute();
    }

    pub fn has_closure(&self, from: u32, to: u32) -> bool { self.closures.contains(&(from, to)) }

    pub fn select_road(&mut self, idx: usize, popup_at: Option<[f32; 2]>) {
        (self.selected_road, self.picker) = (idx, None);
        self.query.clear();
        if let Some(pt) = popup_at { self.popup = Some(MapPopup::Road(idx, pt)); }
        else if matches!(self.popup, Some(MapPopup::Road(old, _)) if old != idx) { self.popup = None; }
    }

    // 批量开启或解除指定有向边封路，保持列表有序后重算路线。
    pub fn set_edges(&mut self, edges: &[(u32, u32)], close: bool) {
        self.closures.retain(|e| !edges.contains(e));
        if close { self.closures.extend_from_slice(edges); self.closures.sort(); }
        self.recompute();
    }

    pub fn toggle_picker(&mut self, p: Picker) {
        self.picker = (self.picker != Some(p)).then_some(p);
        self.query.clear();
    }
}
