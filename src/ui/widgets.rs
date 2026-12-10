// 跨区域共用的纯展示组件与格式化函数：卡片容器、选择框、搜索列表、封路按钮组及距离/时长格式。

use super::theme::{AMBER, RED, SLATE_400, SLATE_900, TEAL};
use crate::domain::navigation::{ClosureTarget, NavAction, NavigationState, RoadClosure};
use eframe::egui::{self, Color32, CornerRadius, FontId, Frame, Margin, Pos2, RichText, Shadow, Stroke, Vec2};
use egui_phosphor::regular;

pub fn format_distance(centimeters: u32) -> String {
    let meters = centimeters as f32 / 100.0;
    if meters >= 1000.0 { format!("{:.2} km", meters / 1000.0) } else { format!("{meters:.0} m") }
}

pub fn format_duration(seconds: u32) -> String {
    match (seconds / 60, seconds % 60) {
        (0, secs) => format!("{secs} 秒"),
        (mins, 0) => format!("{mins} 分钟"),
        (mins, secs) => format!("{mins} 分 {secs} 秒"),
    }
}

// 按字形实际墨迹包围盒居中，避免不同字体基线偏移导致符号偏心。
pub fn draw_centered_glyph(painter: &egui::Painter, center: Pos2, text: &str, font_size: f32, color: Color32) {
    let galley = painter.layout_no_wrap(text.to_owned(), FontId::proportional(font_size), color);
    let ink_center_offset = if galley.mesh_bounds.is_positive() {
        galley.mesh_bounds.center().to_vec2()
    } else {
        galley.size() * 0.5
    };
    painter.galley(center - ink_center_offset, galley, color);
}

pub fn toggle_button(label: &str, is_active: bool, accent_color: Color32) -> egui::Button<'static> {
    let text_color = if is_active { Color32::WHITE } else { accent_color };
    let fill_color = if is_active { accent_color } else { Color32::WHITE };
    egui::Button::new(RichText::new(label.to_owned()).size(12.0).color(text_color)).fill(fill_color)
}

pub fn tinted_box(fill_color: Color32, border_color: Color32, corner_radius: u8) -> Frame {
    Frame::new()
        .fill(fill_color)
        .stroke(Stroke::new(1.0_f32, border_color))
        .corner_radius(corner_radius)
        .inner_margin(Margin::same(8))
}

pub fn card_frame(corner_radius: u8, margin: Margin) -> Frame {
    Frame::new()
        .fill(Color32::WHITE)
        .stroke(Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(15, 23, 42, 26)))
        .corner_radius(CornerRadius::same(corner_radius))
        .inner_margin(margin)
        .shadow(Shadow { offset: [0, 6], blur: 20, spread: 0, color: Color32::from_rgba_unmultiplied(15, 23, 42, 32) })
}

pub fn select_box(ui: &mut egui::Ui, size: Vec2, is_open: bool, text: &str, is_placeholder: bool) -> egui::Response {
    let (rect, response) = ui.allocate_exact_size(size, egui::Sense::click());
    let border_color = if is_open { TEAL } else if response.hovered() { SLATE_400 } else { Color32::from_rgb(203, 213, 225) };
    ui.painter().rect(rect, 6.0, Color32::WHITE, Stroke::new(1.0_f32, border_color), egui::StrokeKind::Inside);
    let text_color = if is_placeholder { SLATE_400 } else { SLATE_900 };
    let galley = ui.painter().layout_no_wrap(text.to_owned(), FontId::proportional(12.5), text_color);
    let text_pos = Pos2::new(rect.left() + 8.0, rect.center().y - galley.size().y * 0.5);
    ui.painter().with_clip_rect(rect.shrink2(Vec2::new(6.0, 2.0))).galley(text_pos, galley, text_color);
    response
}

// 带搜索框的滚动选项列表，由调用方传入检索回调（对接 C++ 后缀平衡 BST）过滤并排序候选项。
// 未指定最大高度时填满剩余空间。
pub fn searchable_list<T: Copy>(
    ui: &mut egui::Ui,
    query: &mut String,
    hint: &str,
    max_height: Option<f32>,
    search: impl FnOnce(&str) -> Vec<(T, String, bool)>,
) -> Option<T> {
    let mut picked_value = None;
    tinted_box(Color32::WHITE, Color32::from_rgb(203, 213, 225), 6).show(ui, |ui| {
        ui.add(egui::TextEdit::singleline(query).hint_text(hint).desired_width(f32::INFINITY));
        let matched_items = search(query);
        egui::ScrollArea::vertical()
            .max_height(max_height.unwrap_or(f32::INFINITY))
            .auto_shrink([true, max_height.is_some()])
            .show(ui, |ui| {
                if matched_items.is_empty() {
                    ui.label(RichText::new("无匹配项").color(SLATE_400).size(12.0));
                }
                for (value, label, is_selected) in matched_items {
                    if ui.selectable_label(is_selected, label).clicked() {
                        picked_value = Some(value);
                    }
                }
            });
    });
    picked_value
}

// 左侧标题（超长省略）+ 可选标签 + 右侧关闭按钮，供封路清单和弹窗共用。
pub fn title_close_row(ui: &mut egui::Ui, title: &str, color: Color32, font_size: f32, badge_text: Option<&str>) -> bool {
    let mut close_clicked = false;
    ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
        if ui.small_button(regular::X).clicked() { close_clicked = true; }
        if let Some(badge) = badge_text { ui.label(RichText::new(badge).size(11.0).color(AMBER)); }
        ui.with_layout(egui::Layout::left_to_right(egui::Align::Center), |ui| {
            ui.add(egui::Label::new(RichText::new(title).size(font_size).color(color).strong()).truncate());
        });
    }));
    close_clicked
}

// 双向全封时只高亮“恢复双向”，单向封路时高亮对应方向的按钮；供左侧管制区和地图弹窗共用。
pub fn road_closure_buttons(ui: &mut egui::Ui, nav: &NavigationState, road_index: usize) -> Option<NavAction> {
    let road = &nav.map.roads[road_index];
    let closure = nav.road_closure(road_index);
    let is_both = closure == RoadClosure::BothClosed;
    let from_short = nav.map.place_short_name(road.from);
    let to_short = nav.map.place_short_name(road.to);
    let mut action = None;
    ui.horizontal_wrapped(|ui| {
        if ui.add(toggle_button(if is_both { "恢复双向" } else { "双向封路" }, is_both, RED)).clicked() {
            action = Some(NavAction::ToggleRoadClosure(road_index, ClosureTarget::Both));
        }
        if ui.add(toggle_button(&format!("{from_short} →"), closure == RoadClosure::ForwardClosed, RED)).clicked() {
            action = Some(NavAction::ToggleRoadClosure(road_index, ClosureTarget::Forward));
        }
        if ui.add(toggle_button(&format!("{to_short} →"), closure == RoadClosure::ReverseClosed, RED)).clicked() {
            action = Some(NavAction::ToggleRoadClosure(road_index, ClosureTarget::Reverse));
        }
    });
    action
}
