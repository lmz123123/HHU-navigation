// 左栏道路管制子区域：只读渲染路段搜索、封路状态与已封清单，返回选路/封路动作。

use super::{Picker, PickerState};
use crate::domain::navigation::{NavAction, NavigationState};
use crate::ui::theme::{GREEN, RED, SLATE_500, SLATE_900};
use crate::ui::widgets::{format_distance, road_closure_buttons, searchable_list, select_box, tinted_box, title_close_row};
use eframe::egui::{self, Color32, RichText, Vec2};

pub fn show(ui: &mut egui::Ui, nav: &NavigationState, picker: &mut PickerState) -> Option<NavAction> {
    let mut action = None;
    ui.horizontal(|ui| {
        ui.label(RichText::new("道路管制").strong().size(13.5).color(SLATE_900));
        if !nav.closed_edges.is_empty() {
            ui.label(RichText::new(format!("（已封 {}）", nav.closed_edges.len())).strong().size(12.0).color(RED));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button("恢复全部").clicked() { action = Some(NavAction::ClearAllClosures); }
            });
        }
    });
    ui.add_space(6.0);

    let is_road_picker_open = picker.is_open(Picker::Road);
    let selected_label = nav.selected_road_index.map(|index| nav.map.road_label(index));
    if select_box(
        ui,
        Vec2::new(ui.available_width(), 28.0),
        is_road_picker_open,
        selected_label.as_deref().unwrap_or("选择路段设置封路..."),
        selected_label.is_none(),
    ).clicked() {
        picker.toggle(Picker::Road);
    }
    if is_road_picker_open {
        let picked = searchable_list(ui, &mut picker.search_query, "搜索路段...", 150.0, |query| {
            nav.map.search_roads(query).into_iter().map(|road_index| (
                road_index,
                format!("{}（{}）", nav.map.road_label(road_index), format_distance(nav.map.roads[road_index].distance_cm)),
                nav.selected_road_index == Some(road_index),
            )).collect()
        });
        if let Some(selected_index) = picked {
            picker.close();
            action = Some(NavAction::SelectRoad(Some(selected_index)));
        }
    }

    if let Some(road_index) = nav.selected_road_index {
        ui.add_space(8.0);
        let road = &nav.map.roads[road_index];
        let closure = nav.road_closure(road_index);
        tinted_box(Color32::from_rgb(248, 250, 252), Color32::from_rgb(226, 232, 240), 8).show(ui, |ui| {
            ui.add(egui::Label::new(RichText::new(nav.map.road_label(road_index)).strong().size(13.0)).wrap());
            ui.horizontal(|ui| {
                ui.label(RichText::new(format!("{} · {}", format_distance(road.distance_cm), nav.map.road_spec(road_index, true))).size(11.0).color(SLATE_500));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let status_color = if closure.is_closed() { RED } else { GREEN };
                    ui.label(RichText::new(closure.label()).strong().size(11.0).color(status_color));
                });
            });
            ui.add_space(6.0);
            action = action.or(road_closure_buttons(ui, nav, road_index));
        });
    }

    if !nav.closed_edges.is_empty() {
        ui.add_space(8.0);
        for &(from, to) in &nav.closed_edges {
            let edge_label = format!("{} → {}", nav.map.place_name(from), nav.map.place_name(to));
            if title_close_row(ui, &edge_label, Color32::from_rgb(159, 18, 57), 11.5, None) {
                action = Some(NavAction::ReopenEdge((from, to)));
            }
        }
    }
    action
}
