// 左栏路线规划子区域：只读渲染出行方式、起终点与途经点表单及下方结果卡片，返回用户动作。

use super::{Picker, PickerState, SidebarOutput, route_card};
use crate::domain::ffi::{MAX_WAYPOINTS, RoutePrefs};
use crate::domain::navigation::{Endpoint, NavAction, NavigationState, RouteState, StopRole};
use crate::ui::theme::{AMBER, GREEN, RED, SLATE_400, SLATE_500, SLATE_600, TEAL};
use crate::ui::widgets::{draw_centered_glyph, searchable_list, select_box, tinted_box};
use eframe::egui::{self, Color32, Frame, Margin, RichText, Stroke, Vec2};
use egui_phosphor::regular;

const INPUT_ROW_HEIGHT: f32 = 26.0;

pub fn show(ui: &mut egui::Ui, nav: &NavigationState, picker: &mut PickerState) -> SidebarOutput {
    let mut output = SidebarOutput { nav_action: draw_mode_and_preference_row(ui, nav), viewport_action: None };
    ui.add_space(6.0);

    tinted_box(Color32::from_rgb(248, 250, 252), Color32::from_rgb(226, 232, 240), 10).show(ui, |ui| {
        ui.horizontal(|ui| {
            let inputs_height = ui.vertical(|ui| {
                ui.set_width(276.0);
                output.nav_action = output.nav_action
                    .or(draw_endpoint_field(ui, nav, picker, Endpoint::Start))
                    .or(draw_waypoint_fields(ui, nav, picker))
                    .or(draw_endpoint_field(ui, nav, picker, Endpoint::End));
            }).response.rect.height();

            ui.vertical(|ui| {
                ui.add_space(((inputs_height - 28.0) * 0.5).max(0.0));
                if swap_endpoints_button(ui, nav.start_place.is_some() || nav.end_place.is_some()) {
                    picker.close();
                    output.nav_action = Some(NavAction::SwapEndpoints);
                }
            });
        });
        ui.separator();
        output.nav_action = output.nav_action.or(draw_waypoint_actions_row(ui, nav, picker));
    });

    match &nav.route_state {
        RouteState::Idle => {}
        RouteState::Unreachable => {
            ui.add_space(8.0);
            tinted_box(Color32::from_rgb(254, 242, 242), Color32::from_rgb(254, 202, 202), 8).show(ui, |ui| {
                ui.label(RichText::new("当前通行规则或封路条件下无法到达目的地。").color(RED).size(12.5));
            });
        }
        RouteState::Ready(route) => {
            ui.add_space(8.0);
            output = output.merge(route_card::show(ui, nav, route));
        }
    }
    output
}

fn draw_mode_and_preference_row(ui: &mut egui::Ui, nav: &NavigationState) -> Option<NavAction> {
    let mut action = None;
    ui.horizontal(|ui| {
        Frame::new().fill(Color32::from_rgb(241, 245, 249)).corner_radius(7).inner_margin(Margin::same(3)).show(ui, |ui| ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 3.0;
            for (mode_label, is_bike) in [("步行", false), ("骑行", true)] {
                let is_selected = nav.prefs.is_bike == is_bike;
                let mode_button = egui::Button::new(RichText::new(mode_label).size(12.5).color(if is_selected { Color32::WHITE } else { SLATE_600 }))
                    .fill(if is_selected { TEAL } else { Color32::TRANSPARENT })
                    .stroke(Stroke::NONE)
                    .corner_radius(5)
                    .min_size(Vec2::new(66.0, 24.0));
                if ui.add(mode_button).clicked() && !is_selected {
                    action = Some(NavAction::SetPrefs(RoutePrefs { is_bike, ..nav.prefs }));
                }
            }
        }));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let mut prefer_smooth = nav.prefs.prefer_smooth;
            if ui.checkbox(&mut prefer_smooth, "无台阶").on_hover_text("避开台阶并优先大路").changed() {
                action = Some(NavAction::SetPrefs(RoutePrefs { prefer_smooth, ..nav.prefs }));
            }
        });
    });
    action
}

fn draw_waypoint_fields(ui: &mut egui::Ui, nav: &NavigationState, picker: &mut PickerState) -> Option<NavAction> {
    let mut action = None;
    for (order_index, &waypoint_id) in nav.display_waypoints().iter().enumerate() {
        let row_picker = Picker::Waypoint(waypoint_id);
        let place_name = nav.map.place_name(waypoint_id);
        if draw_place_input_row(ui, picker, Some(StopRole::Waypoint(order_index)), Some(place_name), row_picker) {
            picker.close();
            action = Some(NavAction::RemoveWaypoint(waypoint_id));
        }
        if picker.is_open(row_picker) && let Some(selected_place_id) = show_place_dropdown(ui, nav, picker) {
            picker.close();
            action = Some(NavAction::ReplaceWaypoint { old: waypoint_id, new: selected_place_id });
        }
    }
    if picker.is_open(Picker::AddWaypoint) {
        draw_place_input_row(ui, picker, None, None, Picker::AddWaypoint);
        if let Some(selected_place_id) = show_place_dropdown(ui, nav, picker) {
            picker.close();
            action = Some(NavAction::AddWaypoint(selected_place_id));
        }
    }
    action
}

fn draw_waypoint_actions_row(ui: &mut egui::Ui, nav: &NavigationState, picker: &mut PickerState) -> Option<NavAction> {
    let mut action = None;
    ui.horizontal(|ui| {
        let can_add_waypoint = nav.waypoints.len() < MAX_WAYPOINTS;
        let add_label = format!("+ 途经点（{}/{MAX_WAYPOINTS}）", nav.waypoints.len());
        if ui.add_enabled(can_add_waypoint, egui::Button::new(add_label).frame(false)).clicked() {
            picker.toggle(Picker::AddWaypoint);
        }
        let has_any_stop = nav.start_place.is_some() || nav.end_place.is_some() || !nav.waypoints.is_empty();
        if has_any_stop && ui.add(egui::Button::new(RichText::new("清空").color(SLATE_500)).frame(false)).clicked() {
            picker.close();
            action = Some(NavAction::ClearAllStops);
        }
        if nav.waypoints.len() > 1 {
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let mut optimize_order = nav.prefs.optimize_order;
                if ui.checkbox(&mut optimize_order, "自动最优").changed() {
                    action = Some(NavAction::SetPrefs(RoutePrefs { optimize_order, ..nav.prefs }));
                }
            });
        }
    });
    action
}

fn draw_endpoint_field(ui: &mut egui::Ui, nav: &NavigationState, picker: &mut PickerState, endpoint: Endpoint) -> Option<NavAction> {
    let (role, row_picker) = match endpoint {
        Endpoint::Start => (StopRole::Start, Picker::Start),
        Endpoint::End => (StopRole::End, Picker::End),
    };
    let current_name = nav.endpoint(endpoint).map(|place_id| nav.map.place_name(place_id));
    if draw_place_input_row(ui, picker, Some(role), current_name, row_picker) {
        picker.close();
        return Some(NavAction::SetEndpoint(endpoint, None));
    }
    if picker.is_open(row_picker) && let Some(selected_place_id) = show_place_dropdown(ui, nav, picker) {
        picker.close();
        return Some(NavAction::SetEndpoint(endpoint, Some(selected_place_id)));
    }
    None
}

fn draw_place_input_row(
    ui: &mut egui::Ui,
    picker: &mut PickerState,
    role: Option<StopRole>,
    selected_name: Option<&str>,
    row_picker: Picker,
) -> bool {
    let (dot_color, order_num, placeholder) = match role {
        Some(StopRole::Start) => (GREEN, None, "起点"),
        Some(StopRole::End) => (RED, None, "终点"),
        Some(StopRole::Waypoint(index)) => (AMBER, Some(index + 1), "途经点"),
        None => (AMBER, None, "选择途经点"),
    };
    let mut clear_clicked = false;
    let show_clear_button = selected_name.is_some();
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = 6.0;
        let (badge_rect, _) = ui.allocate_exact_size(Vec2::new(16.0, INPUT_ROW_HEIGHT), egui::Sense::hover());
        let badge_center = badge_rect.center();
        if let Some(num) = order_num {
            ui.painter().circle_filled(badge_center, 7.5, dot_color);
            draw_centered_glyph(ui.painter(), badge_center, &num.to_string(), 10.0, Color32::WHITE);
        } else {
            ui.painter().circle_filled(badge_center, 7.5, Color32::from_rgba_unmultiplied(dot_color.r(), dot_color.g(), dot_color.b(), 38));
            ui.painter().circle_filled(badge_center, 4.6, dot_color);
        }
        let box_width = if show_clear_button { 222.0 } else { 248.0 };
        if select_box(ui, Vec2::new(box_width, INPUT_ROW_HEIGHT), picker.is_open(row_picker), selected_name.unwrap_or(placeholder), selected_name.is_none()).clicked() {
            picker.toggle(row_picker);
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

fn show_place_dropdown(ui: &mut egui::Ui, nav: &NavigationState, picker: &mut PickerState) -> Option<u32> {
    searchable_list(ui, &mut picker.search_query, "输入关键词筛选...", Some(135.0), |query| {
        nav.map.search_pois(query).into_iter().map(|place_id| (place_id, nav.map.place_name(place_id).to_owned(), false)).collect()
    })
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
