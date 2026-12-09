// 地图点击快捷弹窗子区域：只读渲染地点或路段操作卡，返回领域动作并管理自身关闭。

use super::MapHit;
use super::viewport::MapViewport;
use crate::domain::navigation::{Endpoint, NavAction, NavigationState};
use crate::ui::theme::{AMBER, GREEN, RED, SLATE_500, SLATE_900};
use crate::ui::widgets::{card_frame, format_distance, road_closure_buttons, title_close_row, toggle_button};
use eframe::egui::{self, Id, Margin, Order, Pos2, Rect, RichText, Vec2};

pub fn show(
    ctx: &egui::Context,
    nav: &NavigationState,
    active_popup: &mut Option<MapHit>,
    viewport: &MapViewport,
    map_rect: Rect,
) -> Option<NavAction> {
    let popup = (*active_popup)?;
    let (anchor_map_point, inner_width, estimated_height) = match popup {
        MapHit::Place(_, point) => (point, 240.0_f32, 82.0_f32),
        MapHit::Road(_, point) => (point, 276.0_f32, 122.0_f32),
    };
    let outer_width = (inner_width + 24.0).min((map_rect.width() - 28.0).max(180.0));
    let anchor_screen_pos = viewport.to_screen(map_rect, anchor_map_point);
    let popup_pos = compute_popup_position(map_rect, anchor_screen_pos, outer_width, estimated_height);

    let mut should_close = false;
    let mut action = None;
    egui::Area::new(Id::new("map_popup")).order(Order::Foreground).fixed_pos(popup_pos).constrain(false).fade_in(false).show(ctx, |ui| {
        ui.scope_builder(egui::UiBuilder::new().max_rect(Rect::from_min_size(popup_pos, Vec2::new(outer_width, 220.0))), |ui| {
            card_frame(14, Margin::same(12)).show(ui, |ui| {
                ui.set_width((outer_width - 24.0).max(120.0));
                match popup {
                    MapHit::Place(place_id, _) => {
                        let place = &nav.map.places[place_id as usize];
                        let (is_start, is_end, is_waypoint) = (
                            nav.start_place == Some(place_id),
                            nav.end_place == Some(place_id),
                            nav.waypoints.contains(&place_id),
                        );
                        let stop_badge = (place.stop_minutes > 0).then(|| format!("停留 {}分", place.stop_minutes));
                        if title_close_row(ui, &place.name, SLATE_900, 13.0, stop_badge.as_deref()) { should_close = true; }
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            if ui.add(toggle_button(if is_start { "取消起点" } else { "设为起点" }, is_start, GREEN)).clicked() {
                                action = Some(NavAction::SetEndpoint(Endpoint::Start, (!is_start).then_some(place_id)));
                                should_close = true;
                            }
                            if ui.add(toggle_button(if is_end { "取消终点" } else { "设为终点" }, is_end, RED)).clicked() {
                                action = Some(NavAction::SetEndpoint(Endpoint::End, (!is_end).then_some(place_id)));
                                should_close = true;
                            }
                            if ui.add(toggle_button(if is_waypoint { "移除途经" } else { "+ 途经" }, is_waypoint, AMBER)).clicked() {
                                action = Some(if is_waypoint { NavAction::RemoveWaypoint(place_id) } else { NavAction::AddWaypoint(place_id) });
                                should_close = true;
                            }
                        });
                    }
                    MapHit::Road(road_index, _) => {
                        if title_close_row(ui, &nav.map.road_label(road_index), SLATE_900, 13.0, None) { should_close = true; }
                        let road_meta = format!("{} · {}", format_distance(nav.map.roads[road_index].distance_cm), nav.map.road_spec(road_index, true));
                        ui.label(RichText::new(road_meta).size(11.0).color(SLATE_500));
                        ui.add_space(6.0);
                        action = road_closure_buttons(ui, nav, road_index);
                    }
                }
            });
        });
    });
    if should_close { *active_popup = None; }
    action
}

fn compute_popup_position(
    map_rect: Rect,
    anchor_screen_pos: Pos2,
    outer_width: f32,
    estimated_height: f32,
) -> Pos2 {
    let pos_y = if anchor_screen_pos.y + 18.0 + estimated_height <= map_rect.bottom() - 14.0 {
        (anchor_screen_pos.y + 18.0).max(map_rect.top() + 14.0)
    } else {
        (anchor_screen_pos.y - estimated_height - 14.0)
            .clamp(map_rect.top() + 14.0, (map_rect.bottom() - estimated_height - 14.0).max(map_rect.top() + 14.0))
    };
    let min_x = map_rect.left() + 14.0;
    let max_x = (map_rect.right() - outer_width - 14.0).max(min_x);
    Pos2::new((anchor_screen_pos.x - outer_width * 0.5).clamp(min_x, max_x), pos_y)
}
