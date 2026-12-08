// 路线规划页：出行方式、无台阶偏好、起终点与途经点表单、交换按钮及自动最优开关。

use crate::ffi::MAX_WAYPOINTS;
use crate::state::{AppState, Picker, RouteState};
use crate::ui::{AMBER, GREEN, RED, SLATE_400, SLATE_500, SLATE_600, TEAL, draw_centered_glyph, route_card, searchable_list, select_box, tinted_box};
use eframe::egui::{self, Color32, Frame, Margin, RichText, Stroke, Vec2};
use egui_phosphor::regular;

const INPUT_ROW_HEIGHT: f32 = 26.0;

pub fn show(ui: &mut egui::Ui, state: &mut AppState) {
    let mut needs_recompute = draw_mode_and_preference_row(ui, state);
    ui.add_space(6.0);

    tinted_box(Color32::from_rgb(248, 250, 252), Color32::from_rgb(226, 232, 240), 10).show(ui, |ui| {
        ui.horizontal(|ui| {
            let inputs_height = ui.vertical(|ui| {
                ui.set_width(276.0);
                draw_endpoint_field(ui, state, true);
                draw_waypoint_fields(ui, state);
                draw_endpoint_field(ui, state, false);
            }).response.rect.height();

            ui.vertical(|ui| {
                ui.add_space(((inputs_height - 28.0) * 0.5).max(0.0));
                if swap_endpoints_button(ui, state.start_place.is_some() || state.end_place.is_some()) {
                    std::mem::swap(&mut state.start_place, &mut state.end_place);
                    (state.active_picker, needs_recompute) = (None, true);
                }
            });
        });
        ui.separator();
        needs_recompute |= draw_waypoint_actions_row(ui, state);
    });

    if needs_recompute { state.recompute_route(); }
    match state.route_state.clone() {
        RouteState::Idle => {}
        RouteState::Unreachable => {
            ui.add_space(8.0);
            tinted_box(Color32::from_rgb(254, 242, 242), Color32::from_rgb(254, 202, 202), 8).show(ui, |ui| {
                ui.label(RichText::new("当前通行规则或封路条件下无法到达目的地。").color(RED).size(12.5));
            });
        }
        RouteState::Ready(route) => {
            ui.add_space(8.0);
            route_card::show(ui, state, &route);
        }
    }
}

fn draw_mode_and_preference_row(ui: &mut egui::Ui, state: &mut AppState) -> bool {
    let mut changed = false;
    ui.horizontal(|ui| {
        Frame::new().fill(Color32::from_rgb(241, 245, 249)).corner_radius(7).inner_margin(Margin::same(3)).show(ui, |ui| ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 3.0;
            for (mode_label, is_bike) in [("步行", false), ("骑行", true)] {
                let is_selected = state.is_bike == is_bike;
                let mode_button = egui::Button::new(RichText::new(mode_label).size(12.5).color(if is_selected { Color32::WHITE } else { SLATE_600 }))
                    .fill(if is_selected { TEAL } else { Color32::TRANSPARENT })
                    .stroke(Stroke::NONE)
                    .corner_radius(5)
                    .min_size(Vec2::new(66.0, 24.0));
                if ui.add(mode_button).clicked() && !is_selected {
                    (state.is_bike, changed) = (is_bike, true);
                }
            }
        }));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            changed |= ui.checkbox(&mut state.prefer_smooth, "无台阶").on_hover_text("避开台阶并优先大路").changed();
        });
    });
    changed
}

fn draw_waypoint_fields(ui: &mut egui::Ui, state: &mut AppState) {
    for (order_index, waypoint_id) in state.display_waypoints().to_vec().into_iter().enumerate() {
        let picker = Picker::Waypoint(waypoint_id);
        let place_name = state.map.place_name(waypoint_id).to_owned();
        if draw_place_input_row(ui, state, (AMBER, Some(order_index + 1)), "途经点", Some(&place_name), picker) {
            let mut updated_waypoints = state.waypoints.clone();
            updated_waypoints.retain(|&id| id != waypoint_id);
            state.set_waypoints(updated_waypoints);
            break;
        }
        if state.active_picker == Some(picker) && let Some(selected_place_id) = show_place_dropdown(ui, state) {
            let mut updated_waypoints = state.waypoints.clone();
            *updated_waypoints.iter_mut().find(|id| **id == waypoint_id).unwrap() = selected_place_id;
            state.set_waypoints(updated_waypoints);
            break;
        }
    }
    if state.active_picker == Some(Picker::AddWaypoint) {
        draw_place_input_row(ui, state, (AMBER, None), "选择途经点", None, Picker::AddWaypoint);
        if let Some(selected_place_id) = show_place_dropdown(ui, state) {
            let mut updated_waypoints = state.waypoints.clone();
            updated_waypoints.push(selected_place_id);
            state.set_waypoints(updated_waypoints);
        }
    }
}

fn draw_waypoint_actions_row(ui: &mut egui::Ui, state: &mut AppState) -> bool {
    let mut changed = false;
    ui.horizontal(|ui| {
        let can_add_waypoint = state.waypoints.len() < MAX_WAYPOINTS;
        let add_label = format!("+ 途经点（{}/{MAX_WAYPOINTS}）", state.waypoints.len());
        if ui.add_enabled(can_add_waypoint, egui::Button::new(add_label).frame(false)).clicked() {
            state.toggle_picker(Picker::AddWaypoint);
        }
        let has_any_stop = state.start_place.is_some() || state.end_place.is_some() || !state.waypoints.is_empty();
        if has_any_stop && ui.add(egui::Button::new(RichText::new("清空").color(SLATE_500)).frame(false)).clicked() {
            (state.start_place, state.end_place, state.route_state, state.active_picker) = (None, None, RouteState::Idle, None);
            state.waypoints.clear();
        }
        if state.waypoints.len() > 1 {
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                changed |= ui.checkbox(&mut state.optimize_order, "自动最优").changed();
            });
        }
    });
    changed
}

fn draw_endpoint_field(ui: &mut egui::Ui, state: &mut AppState, is_start: bool) {
    let (dot_color, placeholder, current_place_id, picker) = if is_start {
        (GREEN, "起点", state.start_place, Picker::Start)
    } else {
        (RED, "终点", state.end_place, Picker::End)
    };
    let current_name = current_place_id.map(|place_id| state.map.place_name(place_id).to_owned());
    if draw_place_input_row(ui, state, (dot_color, None), placeholder, current_name.as_deref(), picker) {
        state.set_endpoint(is_start, None);
    }
    if state.active_picker == Some(picker) && let Some(selected_place_id) = show_place_dropdown(ui, state) {
        state.set_endpoint(is_start, Some(selected_place_id));
    }
}

fn draw_place_input_row(
    ui: &mut egui::Ui,
    state: &mut AppState,
    badge: (Color32, Option<usize>),
    placeholder: &str,
    selected_name: Option<&str>,
    picker: Picker,
) -> bool {
    let mut clear_clicked = false;
    let show_clear_button = selected_name.is_some();
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = 6.0;
        let (badge_rect, _) = ui.allocate_exact_size(Vec2::new(16.0, INPUT_ROW_HEIGHT), egui::Sense::hover());
        let (badge_center, dot_color) = (badge_rect.center(), badge.0);
        if let Some(order_num) = badge.1 {
            ui.painter().circle_filled(badge_center, 7.5, dot_color);
            draw_centered_glyph(ui.painter(), badge_center, &order_num.to_string(), 10.0, Color32::WHITE);
        } else {
            ui.painter().circle_filled(badge_center, 7.5, Color32::from_rgba_unmultiplied(dot_color.r(), dot_color.g(), dot_color.b(), 38));
            ui.painter().circle_filled(badge_center, 4.6, dot_color);
        }
        let box_width = if show_clear_button { 222.0 } else { 248.0 };
        if select_box(ui, Vec2::new(box_width, INPUT_ROW_HEIGHT), state.active_picker == Some(picker), selected_name.unwrap_or(placeholder), selected_name.is_none()).clicked() {
            state.toggle_picker(picker);
        }
        if show_clear_button {
            let (clear_rect, clear_response) = ui.allocate_exact_size(Vec2::new(20.0, INPUT_ROW_HEIGHT), egui::Sense::click());
            if clear_response.hovered() {
                ui.painter().rect_filled(clear_rect.shrink2(Vec2::new(0.0, 3.0)), 4.0, Color32::from_rgb(226, 232, 240));
            }
            draw_centered_glyph(ui.painter(), clear_rect.center(), regular::X, 12.0, SLATE_500);
            clear_clicked = clear_response.clicked();
        }
    });
    clear_clicked
}

fn show_place_dropdown(ui: &mut egui::Ui, state: &mut AppState) -> Option<u32> {
    let items = state.map.poi_ids.iter().map(|&place_id| (place_id, state.map.place_name(place_id).to_owned(), false)).collect();
    searchable_list(ui, &mut state.search_query, "输入关键词筛选...", 135.0, items)
}

// 仅在至少选了起点或终点时可点，禁用态仍保留悬停提示。
fn swap_endpoints_button(ui: &mut egui::Ui, enabled: bool) -> bool {
    let button = egui::Button::new(RichText::new(regular::ARROWS_DOWN_UP).size(14.0).color(if enabled { SLATE_600 } else { SLATE_400 }))
        .fill(Color32::from_rgb(241, 245, 249))
        .stroke(Stroke::new(1.0_f32, Color32::from_rgb(203, 213, 225)))
        .corner_radius(6)
        .min_size(Vec2::new(26.0, 28.0));
    ui.add_enabled(enabled, button).on_hover_text("交换起终点").on_disabled_hover_text("交换起终点").clicked()
}
