// 悬浮外壳与角落控件：左侧主面板框、右上角图层工具栏、右下角缩放按钮以及地图点击弹窗。

use crate::state::{AppState, PanelTab};
use crate::ui::viewport::MapViewport;
use crate::ui::{RED, SLATE_900, TEAL, card_frame, closure_tab, draw_centered_glyph, floating_card, plan_tab, popup, toggle_button};
use eframe::egui::{self, Align2, Color32, Margin, Order, Pos2, Rect, RichText, Stroke, Vec2};
use egui_phosphor::regular;

pub const PLANNER_PANEL_WIDTH: f32 = 356.0;

pub fn show_overlays(ctx: &egui::Context, state: &mut AppState, viewport: &mut MapViewport, map_rect: Rect) {
    draw_planner_panel(ctx, state, map_rect);
    draw_layer_toolbar(ctx, state);
    draw_zoom_controls(ctx, viewport);
    popup::show(ctx, state, viewport, map_rect);
}

fn draw_planner_panel(ctx: &egui::Context, state: &mut AppState, map_rect: Rect) {
    let panel_max_height = (map_rect.height() - 28.0).max(200.0);
    let panel_pos = Pos2::new(map_rect.left() + 14.0, map_rect.top() + 14.0);
    floating_card(ctx, "floating_planner", Order::Middle, panel_pos, PLANNER_PANEL_WIDTH, panel_max_height, |ui| {
        ui.horizontal(|ui| {
            ui.label(RichText::new("河海大学常州校区").strong().size(15.0).color(TEAL));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button(if state.panel_open { "收起" } else { "展开" }).clicked() {
                    state.panel_open = !state.panel_open;
                }
                let closure_label = if state.closed_edges.is_empty() {
                    "道路管制".into()
                } else {
                    format!("道路管制 ({})", state.closed_edges.len())
                };
                let is_closure_open = state.panel_open && state.active_tab == PanelTab::Closure;
                let accent_color = if state.closed_edges.is_empty() { TEAL } else { RED };
                if ui.add(toggle_button(&closure_label, is_closure_open, accent_color)).clicked() {
                    state.panel_open = true;
                    state.active_tab = if is_closure_open { PanelTab::Plan } else { PanelTab::Closure };
                }
            });
        });
        if !state.panel_open { return; }
        ui.separator();
        egui::ScrollArea::vertical()
            .id_salt("panel_scroll")
            .max_height(panel_max_height - 64.0)
            .auto_shrink([false, true])
            .show(ui, |ui| match state.active_tab {
                PanelTab::Plan => plan_tab::show(ui, state),
                PanelTab::Closure => closure_tab::show(ui, state, PLANNER_PANEL_WIDTH - 24.0),
            });
    });
}

// 右上角地图图层开关与全图复位。
fn draw_layer_toolbar(ctx: &egui::Context, state: &mut AppState) {
    egui::Area::new("map_toolbar".into()).order(Order::Middle).anchor(Align2::RIGHT_TOP, Vec2::new(-14.0, 14.0)).show(ctx, |ui| {
        card_frame(10, Margin::symmetric(6, 4)).show(ui, |ui| ui.horizontal(|ui| {
            if ui.add(toggle_button("地名", state.show_labels, TEAL)).clicked() { state.show_labels = !state.show_labels; }
            if ui.add(toggle_button("路网", state.show_roads, TEAL)).clicked() { state.show_roads = !state.show_roads; }
            if ui.add(toggle_button("全图", false, TEAL)).clicked() { state.should_reset_viewport = true; }
        }));
    });
}

// 右下角缩放按钮。
fn draw_zoom_controls(ctx: &egui::Context, viewport: &mut MapViewport) {
    egui::Area::new("zoom_controls".into()).order(Order::Middle).anchor(Align2::RIGHT_BOTTOM, Vec2::new(-14.0, -14.0)).show(ctx, |ui| {
        card_frame(10, Margin::same(3)).show(ui, |ui| {
            ui.set_width(30.0);
            ui.spacing_mut().item_spacing.y = 0.0;
            for (icon, zoom_factor, has_divider) in [(regular::PLUS, 1.22, true), (regular::MINUS, 1.0 / 1.22, false)] {
                let (button_rect, response) = ui.allocate_exact_size(Vec2::splat(30.0), egui::Sense::click());
                if response.hovered() {
                    ui.painter().rect_filled(button_rect, 6.0, Color32::from_rgb(241, 245, 249));
                }
                draw_centered_glyph(ui.painter(), button_rect.center(), icon, 15.0, SLATE_900);
                if response.clicked() { viewport.zoom_by(zoom_factor); }
                if has_divider {
                    let (divider_rect, _) = ui.allocate_exact_size(Vec2::new(30.0, 1.0), egui::Sense::hover());
                    ui.painter().line_segment(
                        [Pos2::new(divider_rect.left() + 4.0, divider_rect.center().y), Pos2::new(divider_rect.right() - 4.0, divider_rect.center().y)],
                        Stroke::new(1.0_f32, Color32::from_rgb(226, 232, 240)),
                    );
                }
            }
        });
    });
}
