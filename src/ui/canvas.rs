// 地图画布：维护缩放平移视口，按底图 → 路网/封路 → 路线 → 建筑与标牌 → 悬停提示分层绘制。

use crate::map::{fmt_dist, triangulate_poly};
use crate::state::AppState;
use crate::ui::{AMBER, GREEN, RED, TEAL, draw_centered_glyph};
use eframe::egui::{self, Color32, FontId, Pos2, Rect, Sense, Shape, Stroke, TextureHandle, Vec2};

pub enum MapClick {
    None,
    Blank,
    Poi(u32, [f32; 2]),
    Road(usize, [f32; 2]),
}

pub struct MapViewport {
    pub center: Pos2,
    pub zoom: f32,
    initialized: bool,
}

impl Default for MapViewport {
    fn default() -> Self {
        Self { center: Pos2::new(785.0, 640.0), zoom: 0.72, initialized: false }
    }
}

impl MapViewport {
    pub fn reset(&mut self, rect: Rect, left_inset: f32) {
        self.fit_box(rect, [110.0, 30.0], [1460.0, 1210.0], left_inset);
        self.initialized = true;
    }

    pub fn fit_points(&mut self, rect: Rect, pts: &[[f32; 2]], left_inset: f32) {
        if pts.len() < 2 { return; }
        let (mut min, mut max) = ([f32::MAX; 2], [f32::MIN; 2]);
        for p in pts {
            min = [min[0].min(p[0]), min[1].min(p[1])];
            max = [max[0].max(p[0]), max[1].max(p[1])];
        }
        self.fit_box(rect, min, max, left_inset);
    }

    // 把包围盒缩放到可见区域内，并将中心向左微移半个侧栏宽度以避让左侧悬浮面板。
    fn fit_box(&mut self, rect: Rect, min: [f32; 2], max: [f32; 2], left_inset: f32) {
        let uw = (rect.width() - left_inset - 56.0).max(200.0);
        let uh = (rect.height() - 88.0).max(200.0);
        self.zoom = (uw / (max[0] - min[0]).max(80.0)).min(uh / (max[1] - min[1]).max(80.0)).clamp(0.2, 2.2);
        self.center = Pos2::new((min[0] + max[0]) * 0.5 - left_inset * 0.5 / self.zoom, (min[1] + max[1]) * 0.5);
    }

    pub fn zoom_by(&mut self, f: f32) { self.zoom = (self.zoom * f).clamp(0.2, 3.6); }
    pub fn to_screen(&self, rect: Rect, p: [f32; 2]) -> Pos2 { rect.center() + (Pos2::new(p[0], p[1]) - self.center) * self.zoom }
    fn to_map(&self, rect: Rect, s: Pos2) -> [f32; 2] { let p = self.center + (s - rect.center()) / self.zoom; [p.x, p.y] }
}

pub fn show_map_canvas(
    ui: &mut egui::Ui, vp: &mut MapViewport, tex: &TextureHandle, state: &AppState, left_inset: f32,
) -> (Rect, MapClick) {
    let rect = ui.available_rect_before_wrap();
    if !vp.initialized && rect.width() > 20.0 && rect.height() > 20.0 { vp.reset(rect, left_inset); }
    let resp = ui.allocate_rect(rect, Sense::click_and_drag());
    if resp.dragged_by(egui::PointerButton::Primary) { vp.center -= resp.drag_delta() / vp.zoom; }
    if resp.double_clicked() { vp.reset(rect, left_inset); }
    // 滚轮以鼠标所在地图坐标为锚点缩放，缩放前后指针下对应的地图点不变。
    if let Some(cur) = resp.hover_pos() {
        let scroll = ui.input(|i| i.smooth_scroll_delta.y);
        if scroll.abs() > 0.1 {
            let b = vp.to_map(rect, cur);
            vp.zoom = (vp.zoom * (1.0 + scroll * 0.0022).clamp(0.75, 1.35)).clamp(0.2, 3.6);
            let a = vp.to_map(rect, cur);
            vp.center += Vec2::new(b[0] - a[0], b[1] - a[1]);
        }
    }

    let (painter, map, sz) = (ui.painter_at(rect), &state.map, tex.size_vec2());
    painter.rect_filled(rect, 0.0, Color32::from_rgb(226, 232, 240));
    painter.image(tex.id(), Rect::from_min_max(vp.to_screen(rect, [0.0, 0.0]), vp.to_screen(rect, [sz.x, sz.y])), Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0)), Color32::WHITE);

    // 路网与封路层：主路实线、小路虚线，单向封路在最长子段中点画红色方向箭头。
    for (idx, r) in map.roads.iter().enumerate() {
        let (fwd, rev) = (state.has_closure(r.from, r.to), state.has_closure(r.to, r.from));
        let (closed, sel) = (fwd || rev, state.highlighted_road() == Some(idx));
        if !state.show_roads && !closed && !sel { continue; }
        let pts: Vec<Pos2> = r.points.iter().map(|&p| vp.to_screen(rect, p)).collect();
        if sel || state.show_roads {
            let st = if sel { Stroke::new(6.0_f32, Color32::from_rgba_unmultiplied(245, 158, 11, 235)) }
                else if r.has_stairs { Stroke::new(2.6_f32, Color32::from_rgba_unmultiplied(251, 191, 36, 190)) }
                else if r.is_main { Stroke::new(3.0_f32, Color32::from_rgba_unmultiplied(255, 255, 255, 140)) }
                else { Stroke::new(2.2_f32, Color32::from_rgba_unmultiplied(125, 211, 252, 185)) };
            if !sel && !r.is_main { painter.extend(Shape::dashed_line(&pts, st, 6.0, 5.0)); } else { painter.add(Shape::line(pts.clone(), st)); }
        }
        if closed {
            painter.add(Shape::line(pts.clone(), Stroke::new(7.0_f32, Color32::from_rgba_unmultiplied(255, 255, 255, 230))));
            painter.extend(Shape::dashed_line(&pts, Stroke::new(4.2_f32, Color32::from_rgb(239, 68, 68)), 8.0, 5.0));
            if fwd != rev {
                let w = pts.windows(2).max_by(|a, b| (a[1] - a[0]).length_sq().total_cmp(&(b[1] - b[0]).length_sq())).unwrap();
                let (from, to) = if rev { (w[1], w[0]) } else { (w[0], w[1]) };
                let d = (to - from).normalized();
                let (tip, perp) = (from.lerp(to, 0.55), Vec2::new(-d.y, d.x));
                painter.add(Shape::convex_polygon(vec![tip, tip - d * 10.0 + perp * 5.5, tip - d * 10.0 - perp * 5.5], Color32::from_rgb(239, 68, 68), Stroke::new(1.2_f32, Color32::WHITE)));
            }
        }
    }

    // 规划路线层：先画宽白描边再画蓝线，在卫星底图上保持清晰对比。
    if let Some(r) = state.active_route() {
        let pts: Vec<Pos2> = map.route_polyline(r).into_iter().map(|p| vp.to_screen(rect, p)).collect();
        if pts.len() >= 2 {
            painter.add(Shape::line(pts.clone(), Stroke::new(9.5_f32, Color32::from_rgba_unmultiplied(255, 255, 255, 240))));
            painter.add(Shape::line(pts, Stroke::new(5.2_f32, Color32::from_rgb(37, 99, 235))));
        }
    }

    // 悬停命中优先地点再道路，并计算当前起终点和途经点角标。
    let wps = state.display_waypoints();
    let hover_pt = resp.hover_pos().map(|p| vp.to_map(rect, p));
    let hover_poi = hover_pt.and_then(|pt| map.hit_poi(pt, 12.0 / vp.zoom));
    let hover_road = hover_poi.is_none().then(|| hover_pt.and_then(|pt| map.hit_road(pt, 9.0 / vp.zoom))).flatten();
    let badge_of = |id: u32| -> Option<(String, Color32)> {
        if state.start == Some(id) { Some(("起".into(), GREEN)) }
        else if state.end == Some(id) { Some(("终".into(), RED)) }
        else { wps.iter().position(|&w| w == id).map(|i| (format!("{}", i + 1), AMBER)) }
    };

    // 建筑轮廓层：选中或悬停时三角化半透明填充，普通地点在这里画圆点与地名标签。
    for &id in &map.poi_ids {
        let (place, badge, is_h) = (&map.places[id as usize], badge_of(id), hover_poi == Some(id));
        for poly in &place.polys {
            let (sc, fc, w) = match (&badge, is_h) {
                (Some((_, c)), _) => (*c, Color32::from_rgba_unmultiplied(c.r(), c.g(), c.b(), 86), 2.5_f32),
                (None, true) => (TEAL, Color32::from_rgba_unmultiplied(15, 118, 110, 64), 2.0_f32),
                _ => (Color32::from_rgba_unmultiplied(255, 255, 255, 95), Color32::TRANSPARENT, 1.1_f32),
            };
            if badge.is_some() || is_h {
                let (verts, idx) = triangulate_poly(poly);
                let mut mesh = egui::Mesh::default();
                verts.into_iter().for_each(|v| mesh.colored_vertex(vp.to_screen(rect, v), fc));
                mesh.indices = idx;
                painter.add(Shape::mesh(mesh));
            }
            painter.add(Shape::closed_line(poly.exterior().coords().map(|c| vp.to_screen(rect, [c.x, c.y])).collect(), Stroke::new(w, sc)));
        }
        if badge.is_none() {
            let pos = vp.to_screen(rect, place.anchor);
            if rect.expand(40.0).contains(pos) {
                painter.circle(pos, if is_h { 6.2 } else { 4.8 }, Color32::WHITE, Stroke::new(2.0_f32, TEAL));
                if state.show_labels && (vp.zoom >= 1.05 || place.is_primary) { draw_pill(&painter, pos + Vec2::new(0.0, 14.0), &place.short_name, false); }
            }
        }
    }

    // 起终点与途经点水滴大头针单独后画，保证压在所有建筑轮廓和普通标签之上。
    for &id in &map.poi_ids {
        if let Some((text, color)) = badge_of(id) {
            let (place, pos) = (&map.places[id as usize], vp.to_screen(rect, map.places[id as usize].anchor));
            painter.circle(pos, 5.0, color, Stroke::new(1.8_f32, Color32::WHITE));
            let (head, r, bw) = (pos + Vec2::new(0.0, -24.0), 12.0_f32, 2.2_f32);
            let tri = |rad: f32, dy: f32| vec![pos + Vec2::new(0.0, dy), head + Vec2::new(-rad * 0.86, rad * 0.48), head + Vec2::new(rad * 0.86, rad * 0.48)];
            painter.add(Shape::convex_polygon(tri(r + bw, 2.0), Color32::WHITE, Stroke::NONE));
            painter.circle_filled(head, r + bw, Color32::WHITE);
            painter.add(Shape::convex_polygon(tri(r, 0.0), color, Stroke::NONE));
            painter.circle_filled(head, r, color);
            painter.circle_filled(head, r * 0.72, Color32::from_rgba_unmultiplied(0, 0, 0, 28));
            draw_centered_glyph(&painter, head, &text, 12.0, Color32::WHITE);
            draw_pill(&painter, pos + Vec2::new(0.0, 15.0), &format!("{text} · {}", place.short_name), true);
        }
    }

    // 鼠标悬停提示条，坐标钳制在画布内避免越界。
    if let Some(cur) = resp.hover_pos() {
        let tip = hover_poi.map(|id| {
            let p = &map.places[id as usize];
            if p.stop_minutes > 0 { format!("{}（停留 {} 分钟）", p.name, p.stop_minutes) } else { p.name.clone() }
        }).or_else(|| hover_road.map(|i| format!("{} · {} · {}", map.road_label(i), fmt_dist(map.roads[i].distance_cm), map.road_spec(i, true))));
        if let Some(text) = tip {
            let g = painter.layout_no_wrap(text, FontId::proportional(12.0), Color32::WHITE);
            let sz = g.size() + Vec2::new(12.0, 6.0);
            let x = (cur.x + 6.0).clamp(rect.left() + 8.0, (rect.right() - sz.x - 8.0).max(rect.left() + 8.0));
            let y = (cur.y - 27.0).clamp(rect.top() + 8.0, (rect.bottom() - sz.y - 8.0).max(rect.top() + 8.0));
            painter.rect_filled(Rect::from_min_size(Pos2::new(x, y), sz), 5.0, Color32::from_rgba_unmultiplied(15, 23, 42, 230));
            painter.galley(Pos2::new(x + 6.0, y + 3.0), g, Color32::WHITE);
        }
    }

    // 左键点击判定：地点优先于道路，点到空白处用于关闭弹窗和下拉框。
    let click = if resp.clicked_by(egui::PointerButton::Primary) && let Some(pos) = resp.interact_pointer_pos() {
        let pt = vp.to_map(rect, pos);
        if let Some(poi) = map.hit_poi(pt, 14.0 / vp.zoom) { MapClick::Poi(poi, map.places[poi as usize].anchor) }
        else if let Some(road) = map.hit_road(pt, 10.0 / vp.zoom) { MapClick::Road(road, pt) }
        else { MapClick::Blank }
    } else { MapClick::None };
    (rect, click)
}

fn draw_pill(painter: &egui::Painter, center: Pos2, text: &str, dark: bool) {
    let (fg, bg) = if dark { (Color32::WHITE, Color32::from_rgba_unmultiplied(15, 23, 42, 225)) } else { (Color32::from_rgb(15, 23, 42), Color32::from_rgba_unmultiplied(255, 255, 255, 232)) };
    let g = painter.layout_no_wrap(text.to_owned(), FontId::proportional(11.0), fg);
    let min = center - g.size() * 0.5;
    painter.rect(Rect::from_min_size(min - Vec2::new(5.0, 2.0), g.size() + Vec2::new(10.0, 4.0)), 4.0, bg, Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(15, 23, 42, 35)), egui::StrokeKind::Inside);
    painter.galley(min, g, fg);
}
