// 路线结果卡片子区域：只读渲染总耗时与距离、停靠顺序链及可折叠分段明细，返回清除/聚焦动作。

use super::SidebarOutput;
use crate::domain::ffi::PlannedRoute;
use crate::domain::navigation::{NavAction, NavigationState};
use crate::ui::ViewportAction;
use crate::ui::theme::{AMBER, SLATE_500, SLATE_600, SLATE_900};
use crate::ui::widgets::{format_distance, format_duration, tinted_box};
use eframe::egui::{self, Color32, RichText};

pub fn show(ui: &mut egui::Ui, nav: &NavigationState, route: &PlannedRoute) -> SidebarOutput {
    let mut output = SidebarOutput::default();
    tinted_box(Color32::from_rgb(240, 253, 250), Color32::from_rgb(153, 246, 228), 10).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(RichText::new(format_duration(route.total_seconds())).strong().size(20.0).color(SLATE_900));
            ui.label(RichText::new(format_distance(route.total_distance)).strong().size(12.0).color(Color32::from_rgb(29, 78, 216)));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button("清除").clicked() { output.nav_action = Some(NavAction::ClearEndpoints); }
                if ui.small_button("聚焦").clicked() { output.viewport_action = Some(ViewportAction::FocusRoute); }
            });
        });
        ui.label(RichText::new(nav.route_stop_chain(route)).size(12.0).color(SLATE_600));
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
                let road = &nav.map.roads[road_index];
                let step_title = format!("{} → {}", nav.map.place_name(segment.from), nav.map.place_name(segment.to));
                let step_detail = format!(
                    "{} · {} · {}",
                    format_distance(road.distance_cm),
                    format_duration(road.travel_time(nav.prefs.is_bike)),
                    nav.map.road_spec(road_index, false),
                );
                ui.label(RichText::new(step_title).size(12.0).strong());
                ui.label(RichText::new(step_detail).size(11.0).color(if road.has_stairs { AMBER } else { SLATE_500 }));
            }
        });
    }
    output
}
