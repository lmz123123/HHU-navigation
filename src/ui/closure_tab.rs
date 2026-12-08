// 道路管制页：搜索路段、查看通行状态、设置单/双向封路以及管理已封清单。

use crate::map::format_distance;
use crate::state::{AppState, Picker};
use crate::ui::{GREEN, RED, SLATE_500, searchable_list, select_box, tinted_box, title_close_row, toggle_button};
use eframe::egui::{self, Color32, RichText, Vec2};

pub fn show(ui: &mut egui::Ui, state: &mut AppState, panel_inner_width: f32) {
    let is_road_picker_open = state.active_picker == Some(Picker::Road);
    if select_box(ui, Vec2::new(panel_inner_width, 28.0), is_road_picker_open, &state.map.road_label(state.selected_road_index), false).clicked() {
        state.toggle_picker(Picker::Road);
    }
    if is_road_picker_open {
        let road_items = (0..state.map.roads.len())
            .map(|road_index| (
                road_index,
                format!("{}（{}）", state.map.road_label(road_index), format_distance(state.map.roads[road_index].distance_cm)),
                state.selected_road_index == road_index,
            ))
            .collect();
        if let Some(selected_index) = searchable_list(ui, &mut state.search_query, "搜索路段...", 150.0, road_items) {
            state.select_road(selected_index, None);
        }
    }
    ui.add_space(8.0);

    let road_index = state.selected_road_index;
    let (from, to, distance_cm) = {
        let road = &state.map.roads[road_index];
        (road.from, road.to, road.distance_cm)
    };
    let (is_forward_closed, is_reverse_closed) = (state.is_edge_closed(from, to), state.is_edge_closed(to, from));
    let closure_status = if is_forward_closed && is_reverse_closed {
        "双向封闭"
    } else if is_forward_closed || is_reverse_closed {
        "单向封闭"
    } else {
        "正常通行"
    };

    tinted_box(Color32::from_rgb(248, 250, 252), Color32::from_rgb(226, 232, 240), 8).show(ui, |ui| {
        ui.add(egui::Label::new(RichText::new(state.map.road_label(road_index)).strong().size(13.0)).wrap());
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("{} · {}", format_distance(distance_cm), state.map.road_spec(road_index, true))).size(11.0).color(SLATE_500));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let status_color = if is_forward_closed || is_reverse_closed { RED } else { GREEN };
                ui.label(RichText::new(closure_status).strong().size(11.0).color(status_color));
            });
        });
        ui.add_space(6.0);
        draw_road_closure_buttons(ui, state, road_index);
    });

    if !state.closed_edges.is_empty() {
        ui.add_space(10.0);
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("已封闭（{}）", state.closed_edges.len())).strong().size(12.0));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button("恢复全部").clicked() {
                    state.closed_edges.clear();
                    state.recompute_route();
                }
            });
        });
        let mut edge_to_reopen = None;
        for &(from, to) in &state.closed_edges {
            let edge_label = format!("{} → {}", state.map.place_name(from), state.map.place_name(to));
            if title_close_row(ui, &edge_label, Color32::from_rgb(159, 18, 57), 11.5, None) {
                edge_to_reopen = Some((from, to));
            }
        }
        if let Some(edge) = edge_to_reopen {
            state.set_edges_closed(&[edge], false);
        }
    }
}

// 双向全封时只高亮“恢复双向”，单向封路时高亮对应方向的按钮；供管制页和地图弹窗复用。
pub fn draw_road_closure_buttons(ui: &mut egui::Ui, state: &mut AppState, road_index: usize) {
    let (from, to) = (state.map.roads[road_index].from, state.map.roads[road_index].to);
    let (is_forward_closed, is_reverse_closed) = (state.is_edge_closed(from, to), state.is_edge_closed(to, from));
    let is_both_closed = is_forward_closed && is_reverse_closed;
    let from_short_name = state.map.place_short_name(from).to_owned();
    let to_short_name = state.map.place_short_name(to).to_owned();
    let (forward_edge, reverse_edge) = ((from, to), (to, from));
    ui.horizontal_wrapped(|ui| {
        if ui.add(toggle_button(if is_both_closed { "恢复双向" } else { "双向封路" }, is_both_closed, RED)).clicked() {
            state.set_edges_closed(&[forward_edge, reverse_edge], !is_both_closed);
        }
        if ui.add(toggle_button(&format!("{from_short_name} →"), is_forward_closed && !is_both_closed, RED)).clicked() {
            state.set_edges_closed(&[forward_edge], !is_forward_closed);
        }
        if ui.add(toggle_button(&format!("{to_short_name} →"), is_reverse_closed && !is_both_closed, RED)).clicked() {
            state.set_edges_closed(&[reverse_edge], !is_reverse_closed);
        }
    });
}
