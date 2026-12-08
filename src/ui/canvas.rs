// 地图画布：按底图 → 路网/封路 → 路线 → 建筑与标牌 → 悬停提示分层绘制，并处理拖拽缩放与点击命中。

use crate::map::{CampusMap, format_distance, triangulate_polygon};
use crate::state::AppState;
use crate::ui::viewport::MapViewport;
use crate::ui::{AMBER, GREEN, RED, TEAL, draw_centered_glyph};
use eframe::egui::{self, Color32, FontId, Pos2, Rect, Sense, Shape, Stroke, TextureHandle, Vec2};

pub enum MapClick {
    None,
    Blank,
    Poi(u32, [f32; 2]),
    Road(usize, [f32; 2]),
}

struct HoverTarget {
    screen_pos: Option<Pos2>,
    poi_id: Option<u32>,
    road_index: Option<usize>,
}

pub fn show_map_canvas(
    ui: &mut egui::Ui,
    viewport: &mut MapViewport,
    map_texture: &TextureHandle,
    state: &AppState,
    left_inset: f32,
) -> (Rect, MapClick) {
    let canvas_rect = ui.available_rect_before_wrap();
    if !viewport.initialized && canvas_rect.width() > 20.0 && canvas_rect.height() > 20.0 {
        viewport.reset(canvas_rect, left_inset);
    }
    let response = ui.allocate_rect(canvas_rect, Sense::click_and_drag());
    handle_viewport_gestures(ui, &response, canvas_rect, viewport, left_inset);

    let painter = ui.painter_at(canvas_rect);
    draw_satellite_background(&painter, canvas_rect, viewport, map_texture);
    draw_roads_and_closures(&painter, canvas_rect, viewport, state);
    draw_active_route(&painter, canvas_rect, viewport, state);

    let hover_target = hit_test_hover(&response, canvas_rect, viewport, &state.map);
    draw_building_polygons_and_labels(&painter, canvas_rect, viewport, state, hover_target.poi_id);
    draw_route_stop_pins(&painter, canvas_rect, viewport, state);
    draw_hover_tooltip(&painter, canvas_rect, &state.map, &hover_target);

    let map_click = resolve_canvas_click(&response, canvas_rect, viewport, &state.map);
    (canvas_rect, map_click)
}

fn handle_viewport_gestures(
    ui: &egui::Ui,
    response: &egui::Response,
    canvas_rect: Rect,
    viewport: &mut MapViewport,
    left_inset: f32,
) {
    if response.dragged_by(egui::PointerButton::Primary) {
        viewport.center -= response.drag_delta() / viewport.zoom;
    }
    if response.double_clicked() {
        viewport.reset(canvas_rect, left_inset);
    }
    // 滚轮以鼠标所在地图坐标为锚点缩放，缩放前后指针下对应的地图点不变。
    if let Some(hover_screen_pos) = response.hover_pos() {
        let scroll_delta = ui.input(|input| input.smooth_scroll_delta.y);
        if scroll_delta.abs() > 0.1 {
            let before_zoom_point = viewport.to_map(canvas_rect, hover_screen_pos);
            viewport.zoom = (viewport.zoom * (1.0 + scroll_delta * 0.0022).clamp(0.75, 1.35)).clamp(0.2, 3.6);
            let after_zoom_point = viewport.to_map(canvas_rect, hover_screen_pos);
            viewport.center += Vec2::new(before_zoom_point[0] - after_zoom_point[0], before_zoom_point[1] - after_zoom_point[1]);
        }
    }
}

fn draw_satellite_background(
    painter: &egui::Painter,
    canvas_rect: Rect,
    viewport: &MapViewport,
    map_texture: &TextureHandle,
) {
    let texture_size = map_texture.size_vec2();
    let image_rect = Rect::from_min_max(
        viewport.to_screen(canvas_rect, [0.0, 0.0]),
        viewport.to_screen(canvas_rect, [texture_size.x, texture_size.y]),
    );
    painter.rect_filled(canvas_rect, 0.0, Color32::from_rgb(226, 232, 240));
    painter.image(map_texture.id(), image_rect, Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0)), Color32::WHITE);
}

// 路网与封路层：主路实线、小路虚线，单向封路在最长子段中点画红色方向箭头。
fn draw_roads_and_closures(painter: &egui::Painter, canvas_rect: Rect, viewport: &MapViewport, state: &AppState) {
    for (road_index, road) in state.map.roads.iter().enumerate() {
        let is_forward_closed = state.is_edge_closed(road.from, road.to);
        let is_reverse_closed = state.is_edge_closed(road.to, road.from);
        let is_closed = is_forward_closed || is_reverse_closed;
        let is_selected = state.highlighted_road_index() == Some(road_index);
        if !state.show_roads && !is_closed && !is_selected {
            continue;
        }
        let screen_points: Vec<Pos2> = road.points.iter().map(|&point| viewport.to_screen(canvas_rect, point)).collect();
        if is_selected || state.show_roads {
            let road_stroke = if is_selected {
                Stroke::new(6.0_f32, Color32::from_rgba_unmultiplied(245, 158, 11, 235))
            } else if road.has_stairs {
                Stroke::new(2.6_f32, Color32::from_rgba_unmultiplied(251, 191, 36, 190))
            } else if road.is_main {
                Stroke::new(3.0_f32, Color32::from_rgba_unmultiplied(255, 255, 255, 140))
            } else {
                Stroke::new(2.2_f32, Color32::from_rgba_unmultiplied(125, 211, 252, 185))
            };
            if !is_selected && !road.is_main {
                painter.extend(Shape::dashed_line(&screen_points, road_stroke, 6.0, 5.0));
            } else {
                painter.add(Shape::line(screen_points.clone(), road_stroke));
            }
        }
        if is_closed {
            painter.add(Shape::line(screen_points.clone(), Stroke::new(7.0_f32, Color32::from_rgba_unmultiplied(255, 255, 255, 230))));
            painter.extend(Shape::dashed_line(&screen_points, Stroke::new(4.2_f32, Color32::from_rgb(239, 68, 68)), 8.0, 5.0));
            if is_forward_closed != is_reverse_closed {
                let longest_segment = screen_points.windows(2)
                    .max_by(|a, b| (a[1] - a[0]).length_sq().total_cmp(&(b[1] - b[0]).length_sq()))
                    .unwrap();
                let (from_pos, to_pos) = if is_reverse_closed { (longest_segment[1], longest_segment[0]) } else { (longest_segment[0], longest_segment[1]) };
                let direction = (to_pos - from_pos).normalized();
                let arrow_tip = from_pos.lerp(to_pos, 0.55);
                let perpendicular = Vec2::new(-direction.y, direction.x);
                let arrow_triangle = vec![arrow_tip, arrow_tip - direction * 10.0 + perpendicular * 5.5, arrow_tip - direction * 10.0 - perpendicular * 5.5];
                painter.add(Shape::convex_polygon(arrow_triangle, Color32::from_rgb(239, 68, 68), Stroke::new(1.2_f32, Color32::WHITE)));
            }
        }
    }
}

// 规划路线层：先画宽白描边再画蓝线，在卫星底图上保持清晰对比。
fn draw_active_route(painter: &egui::Painter, canvas_rect: Rect, viewport: &MapViewport, state: &AppState) {
    let Some(route) = state.active_route() else { return };
    let route_points: Vec<Pos2> = state.map.route_polyline(route).into_iter().map(|point| viewport.to_screen(canvas_rect, point)).collect();
    if route_points.len() >= 2 {
        painter.add(Shape::line(route_points.clone(), Stroke::new(9.5_f32, Color32::from_rgba_unmultiplied(255, 255, 255, 240))));
        painter.add(Shape::line(route_points, Stroke::new(5.2_f32, Color32::from_rgb(37, 99, 235))));
    }
}

// 悬停命中优先地点再道路。
fn hit_test_hover(response: &egui::Response, canvas_rect: Rect, viewport: &MapViewport, map: &CampusMap) -> HoverTarget {
    let screen_pos = response.hover_pos();
    let map_point = screen_pos.map(|pos| viewport.to_map(canvas_rect, pos));
    let poi_id = map_point.and_then(|point| map.hit_poi(point, 12.0 / viewport.zoom));
    let road_index = poi_id.is_none().then(|| map_point.and_then(|point| map.hit_road(point, 9.0 / viewport.zoom))).flatten();
    HoverTarget { screen_pos, poi_id, road_index }
}

fn route_stop_badge(state: &AppState, place_id: u32) -> Option<(String, Color32)> {
    if state.start_place == Some(place_id) {
        Some(("起".into(), GREEN))
    } else if state.end_place == Some(place_id) {
        Some(("终".into(), RED))
    } else {
        state.display_waypoints().iter().position(|&waypoint_id| waypoint_id == place_id).map(|index| (format!("{}", index + 1), AMBER))
    }
}

// 建筑轮廓层：选中或悬停时三角化半透明填充，普通地点在这里画圆点与地名标签。
fn draw_building_polygons_and_labels(
    painter: &egui::Painter,
    canvas_rect: Rect,
    viewport: &MapViewport,
    state: &AppState,
    hovered_poi_id: Option<u32>,
) {
    for &place_id in &state.map.poi_ids {
        let place = &state.map.places[place_id as usize];
        let badge = route_stop_badge(state, place_id);
        let is_hovered = hovered_poi_id == Some(place_id);
        for polygon in &place.polys {
            let (stroke_color, fill_color, stroke_width) = match (&badge, is_hovered) {
                (Some((_, badge_color)), _) => (*badge_color, Color32::from_rgba_unmultiplied(badge_color.r(), badge_color.g(), badge_color.b(), 86), 2.5_f32),
                (None, true) => (TEAL, Color32::from_rgba_unmultiplied(15, 118, 110, 64), 2.0_f32),
                _ => (Color32::from_rgba_unmultiplied(255, 255, 255, 95), Color32::TRANSPARENT, 1.1_f32),
            };
            if badge.is_some() || is_hovered {
                let (vertices, triangle_indices) = triangulate_polygon(polygon);
                let mut mesh = egui::Mesh::default();
                vertices.into_iter().for_each(|vertex| mesh.colored_vertex(viewport.to_screen(canvas_rect, vertex), fill_color));
                mesh.indices = triangle_indices;
                painter.add(Shape::mesh(mesh));
            }
            let outline_points = polygon.exterior().coords().map(|coord| viewport.to_screen(canvas_rect, [coord.x, coord.y])).collect();
            painter.add(Shape::closed_line(outline_points, Stroke::new(stroke_width, stroke_color)));
        }
        if badge.is_none() {
            let anchor_screen_pos = viewport.to_screen(canvas_rect, place.anchor);
            if canvas_rect.expand(40.0).contains(anchor_screen_pos) {
                painter.circle(anchor_screen_pos, if is_hovered { 6.2 } else { 4.8 }, Color32::WHITE, Stroke::new(2.0_f32, TEAL));
                if state.show_labels && (viewport.zoom >= 1.05 || place.is_primary) {
                    draw_label_pill(painter, anchor_screen_pos + Vec2::new(0.0, 14.0), &place.short_name, false);
                }
            }
        }
    }
}

// 起终点与途经点水滴大头针单独后画，保证压在所有建筑轮廓和普通标签之上。
fn draw_route_stop_pins(painter: &egui::Painter, canvas_rect: Rect, viewport: &MapViewport, state: &AppState) {
    for &place_id in &state.map.poi_ids {
        let Some((badge_text, badge_color)) = route_stop_badge(state, place_id) else { continue };
        let place = &state.map.places[place_id as usize];
        let anchor_pos = viewport.to_screen(canvas_rect, place.anchor);
        painter.circle(anchor_pos, 5.0, badge_color, Stroke::new(1.8_f32, Color32::WHITE));
        let pin_head = anchor_pos + Vec2::new(0.0, -24.0);
        let pin_radius = 12.0_f32;
        let border_width = 2.2_f32;
        let pin_tail = |radius: f32, tip_offset_y: f32| {
            vec![
                anchor_pos + Vec2::new(0.0, tip_offset_y),
                pin_head + Vec2::new(-radius * 0.86, radius * 0.48),
                pin_head + Vec2::new(radius * 0.86, radius * 0.48),
            ]
        };
        painter.add(Shape::convex_polygon(pin_tail(pin_radius + border_width, 2.0), Color32::WHITE, Stroke::NONE));
        painter.circle_filled(pin_head, pin_radius + border_width, Color32::WHITE);
        painter.add(Shape::convex_polygon(pin_tail(pin_radius, 0.0), badge_color, Stroke::NONE));
        painter.circle_filled(pin_head, pin_radius, badge_color);
        painter.circle_filled(pin_head, pin_radius * 0.72, Color32::from_rgba_unmultiplied(0, 0, 0, 28));
        draw_centered_glyph(painter, pin_head, &badge_text, 12.0, Color32::WHITE);
        draw_label_pill(painter, anchor_pos + Vec2::new(0.0, 15.0), &format!("{badge_text} · {}", place.short_name), true);
    }
}

// 鼠标悬停提示条，坐标钳制在画布内避免越界。
fn draw_hover_tooltip(painter: &egui::Painter, canvas_rect: Rect, map: &CampusMap, hover: &HoverTarget) {
    let Some(cursor_pos) = hover.screen_pos else { return };
    let tooltip_text = hover.poi_id.map(|place_id| {
        let place = &map.places[place_id as usize];
        if place.stop_minutes > 0 { format!("{}（停留 {} 分钟）", place.name, place.stop_minutes) } else { place.name.clone() }
    }).or_else(|| {
        hover.road_index.map(|road_index| {
            format!("{} · {} · {}", map.road_label(road_index), format_distance(map.roads[road_index].distance_cm), map.road_spec(road_index, true))
        })
    });
    if let Some(text) = tooltip_text {
        let galley = painter.layout_no_wrap(text, FontId::proportional(12.0), Color32::WHITE);
        let tooltip_size = galley.size() + Vec2::new(12.0, 6.0);
        let pos_x = (cursor_pos.x + 6.0).clamp(canvas_rect.left() + 8.0, (canvas_rect.right() - tooltip_size.x - 8.0).max(canvas_rect.left() + 8.0));
        let pos_y = (cursor_pos.y - 27.0).clamp(canvas_rect.top() + 8.0, (canvas_rect.bottom() - tooltip_size.y - 8.0).max(canvas_rect.top() + 8.0));
        painter.rect_filled(Rect::from_min_size(Pos2::new(pos_x, pos_y), tooltip_size), 5.0, Color32::from_rgba_unmultiplied(15, 23, 42, 230));
        painter.galley(Pos2::new(pos_x + 6.0, pos_y + 3.0), galley, Color32::WHITE);
    }
}

// 左键点击判定：地点优先于道路，点到空白处用于关闭弹窗和下拉框。
fn resolve_canvas_click(response: &egui::Response, canvas_rect: Rect, viewport: &MapViewport, map: &CampusMap) -> MapClick {
    if response.clicked_by(egui::PointerButton::Primary) && let Some(click_screen_pos) = response.interact_pointer_pos() {
        let click_map_point = viewport.to_map(canvas_rect, click_screen_pos);
        if let Some(place_id) = map.hit_poi(click_map_point, 14.0 / viewport.zoom) {
            MapClick::Poi(place_id, map.places[place_id as usize].anchor)
        } else if let Some(road_index) = map.hit_road(click_map_point, 10.0 / viewport.zoom) {
            MapClick::Road(road_index, click_map_point)
        } else {
            MapClick::Blank
        }
    } else {
        MapClick::None
    }
}

fn draw_label_pill(painter: &egui::Painter, center: Pos2, text: &str, is_dark: bool) {
    let (text_color, fill_color) = if is_dark {
        (Color32::WHITE, Color32::from_rgba_unmultiplied(15, 23, 42, 225))
    } else {
        (Color32::from_rgb(15, 23, 42), Color32::from_rgba_unmultiplied(255, 255, 255, 232))
    };
    let galley = painter.layout_no_wrap(text.to_owned(), FontId::proportional(11.0), text_color);
    let text_min = center - galley.size() * 0.5;
    let pill_rect = Rect::from_min_size(text_min - Vec2::new(5.0, 2.0), galley.size() + Vec2::new(10.0, 4.0));
    painter.rect(pill_rect, 4.0, fill_color, Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(15, 23, 42, 35)), egui::StrokeKind::Inside);
    painter.galley(text_min, galley, text_color);
}
