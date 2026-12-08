// 路线结果卡片：总耗时与距离、停靠顺序链、途经停留时间以及可折叠分段明细。

use crate::ffi::PlannedRoute;
use crate::map::{format_distance, format_duration};
use crate::state::{AppState, RouteState};
use crate::ui::{AMBER, SLATE_500, SLATE_600, SLATE_900, tinted_box};
use eframe::egui::{self, Color32, RichText};
use itertools::Itertools;

// “清除”会在当帧清空起终点，因此下方展示停靠链时保留 if let 防护。
pub fn show(ui: &mut egui::Ui, state: &mut AppState, route: &PlannedRoute) {
    tinted_box(Color32::from_rgb(240, 253, 250), Color32::from_rgb(153, 246, 228), 10).show(ui, |ui| {
        ui.horizontal(|ui| {
            let total_seconds = route.travel_time + route.waypoint_stop_time * 60;
            ui.label(RichText::new(format_duration(total_seconds)).strong().size(20.0).color(SLATE_900));
            ui.label(RichText::new(format_distance(route.total_distance)).strong().size(12.0).color(Color32::from_rgb(29, 78, 216)));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button("清除").clicked() {
                    (state.start_place, state.end_place, state.route_state) = (None, None, RouteState::Idle);
                }
                if ui.small_button("聚焦").clicked() { state.should_focus_route = true; }
            });
        });
        if let (Some(start_id), Some(end_id)) = (state.start_place, state.end_place) {
            let stop_chain = std::iter::once(start_id)
                .chain(route.ordered_waypoints.iter().copied())
                .chain(std::iter::once(end_id))
                .map(|place_id| state.map.place_name(place_id))
                .join(" → ");
            ui.label(RichText::new(stop_chain).size(12.0).color(SLATE_600));
        }
        if route.waypoint_stop_time > 0 {
            ui.separator();
            ui.horizontal(|ui| {
                ui.label(RichText::new(format!("在途 {}", format_duration(route.travel_time))).size(12.0).color(SLATE_500));
                ui.label(RichText::new(format!("停留 {} 分钟", route.waypoint_stop_time)).size(12.0).color(AMBER));
            });
        }
    });
    ui.add_space(6.0);
    if route.segments.is_empty() {
        ui.label(RichText::new("已在目的地").size(12.0).color(SLATE_500));
    } else {
        egui::CollapsingHeader::new(format!("路线明细（{} 段）", route.segments.len())).id_salt("route_steps").show(ui, |ui| {
            for segment in &route.segments {
                let road_index = segment.road as usize;
                let road = &state.map.roads[road_index];
                let step_title = format!("{} → {}", state.map.place_name(segment.from), state.map.place_name(segment.to));
                let step_detail = format!(
                    "{} · {} · {}",
                    format_distance(road.distance_cm),
                    format_duration(road.travel_time(state.is_bike)),
                    state.map.road_spec(road_index, false),
                );
                ui.label(RichText::new(step_title).size(12.0).strong());
                ui.label(RichText::new(step_detail).size(11.0).color(if road.has_stairs { AMBER } else { SLATE_500 }));
            }
        });
    }
}
