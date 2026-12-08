// 地图点击快捷弹窗：点击地点或路段后弹出操作卡，优先放点击点下方并自动避开左侧悬浮面板。

use crate::map::format_distance;
use crate::state::{AppState, MapPopup};
use crate::ui::closure_tab::draw_road_closure_buttons;
use crate::ui::viewport::MapViewport;
use crate::ui::{AMBER, GREEN, RED, SLATE_500, SLATE_900, floating_card, title_close_row, toggle_button};
use eframe::egui::{self, Order, Pos2, Rect, RichText};

pub fn show(ctx: &egui::Context, state: &mut AppState, viewport: &MapViewport, map_rect: Rect) {
    let Some(active_popup) = state.active_popup else { return };
    let (anchor_map_point, inner_width, estimated_height) = match active_popup {
        MapPopup::Place(_, point) => (point, 240.0_f32, 82.0_f32),
        MapPopup::Road(_, point) => (point, 276.0_f32, 122.0_f32),
    };
    let outer_width = (inner_width + 24.0).min((map_rect.width() - 28.0).max(180.0));
    let anchor_screen_pos = viewport.to_screen(map_rect, anchor_map_point);
    let popup_pos = compute_popup_position(ctx, map_rect, anchor_screen_pos, outer_width, estimated_height);

    let mut should_close = false;
    floating_card(ctx, "map_popup", Order::Foreground, popup_pos, outer_width, 220.0, |ui| match active_popup {
        MapPopup::Place(place_id, _) => {
            let place_name = state.map.places[place_id as usize].name.clone();
            let stop_minutes = state.map.places[place_id as usize].stop_minutes;
            let (is_start, is_end, is_waypoint) = (
                state.start_place == Some(place_id),
                state.end_place == Some(place_id),
                state.waypoints.contains(&place_id),
            );
            let stop_badge = (stop_minutes > 0).then(|| format!("停留 {stop_minutes}分"));
            if title_close_row(ui, &place_name, SLATE_900, 13.0, stop_badge.as_deref()) { should_close = true; }
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                if ui.add(toggle_button(if is_start { "取消起点" } else { "设为起点" }, is_start, GREEN)).clicked() {
                    state.set_endpoint(true, (!is_start).then_some(place_id));
                    should_close = true;
                }
                if ui.add(toggle_button(if is_end { "取消终点" } else { "设为终点" }, is_end, RED)).clicked() {
                    state.set_endpoint(false, (!is_end).then_some(place_id));
                    should_close = true;
                }
                if ui.add(toggle_button(if is_waypoint { "移除途经" } else { "+ 途经" }, is_waypoint, AMBER)).clicked() {
                    let mut updated_waypoints = state.waypoints.clone();
                    if is_waypoint { updated_waypoints.retain(|&id| id != place_id); } else { updated_waypoints.push(place_id); }
                    state.set_waypoints(updated_waypoints);
                    should_close = true;
                }
            });
        }
        MapPopup::Road(road_index, _) => {
            if title_close_row(ui, &state.map.road_label(road_index), SLATE_900, 13.0, None) { should_close = true; }
            let road_meta = format!("{} · {}", format_distance(state.map.roads[road_index].distance_cm), state.map.road_spec(road_index, true));
            ui.label(RichText::new(road_meta).size(11.0).color(SLATE_500));
            ui.add_space(6.0);
            draw_road_closure_buttons(ui, state, road_index);
        }
    });
    if should_close { state.active_popup = None; }
}

fn compute_popup_position(
    ctx: &egui::Context,
    map_rect: Rect,
    anchor_screen_pos: Pos2,
    outer_width: f32,
    estimated_height: f32,
) -> Pos2 {
    let pos_y = if anchor_screen_pos.y + 18.0 + estimated_height <= map_rect.bottom() - 14.0 {
        (anchor_screen_pos.y + 18.0).max(map_rect.top() + 14.0)
    } else {
        (anchor_screen_pos.y - estimated_height - 14.0)
            .clamp(map_rect.top() + 52.0, (map_rect.bottom() - estimated_height - 14.0).max(map_rect.top() + 14.0))
    };
    let mut min_x = map_rect.left() + 14.0;
    let max_x = (map_rect.right() - outer_width - 14.0).max(min_x);
    if let Some(planner_rect) = ctx.memory(|memory| memory.area_rect(egui::Id::new("floating_planner")))
        && pos_y < planner_rect.bottom() + 8.0
        && pos_y + estimated_height > planner_rect.top() - 8.0
    {
        min_x = (planner_rect.right() + 10.0).min(max_x);
    }
    Pos2::new((anchor_screen_pos.x - outer_width * 0.5).clamp(min_x, max_x), pos_y)
}
