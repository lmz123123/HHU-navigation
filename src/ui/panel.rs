// 悬浮面板与地图弹窗：路线规划页、道路管制页、右上图层工具栏、右下缩放钮及点击快捷卡。

use crate::ffi::{MAX_WAYPOINTS, PlannedRoute};
use crate::map::{fmt_dist, fmt_dur};
use crate::state::{AppState, MapPopup, PanelTab, Picker, RouteState};
use crate::ui::canvas::MapViewport;
use crate::ui::{
    AMBER, GREEN, RED, SLATE_400, SLATE_500, SLATE_600, SLATE_900, TEAL, card_frame, draw_centered_glyph, floating_card,
    searchable_list, select_box, tinted_box, toggle_btn,
};
use eframe::egui::{self, Align2, Color32, Frame, Margin, Order, Pos2, Rect, RichText, Stroke, Vec2};

pub const PLANNER_W: f32 = 356.0;
const ROW_H: f32 = 26.0;

pub fn show_panels(ctx: &egui::Context, state: &mut AppState, vp: &mut MapViewport, map_rect: Rect) {
    let max_h = (map_rect.height() - 28.0).max(200.0);
    floating_card(ctx, "floating_planner", Order::Middle, Pos2::new(map_rect.left() + 14.0, map_rect.top() + 14.0), PLANNER_W, max_h, |ui| {
        ui.horizontal(|ui| {
            ui.label(RichText::new("河海大学常州校区").strong().size(15.0).color(TEAL));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button(if state.panel_open { "收起" } else { "展开" }).clicked() { state.panel_open = !state.panel_open; }
                let lbl = if state.closures.is_empty() { "道路管制".into() } else { format!("道路管制 ({})", state.closures.len()) };
                let active = state.panel_open && state.tab == PanelTab::Closure;
                if ui.add(toggle_btn(&lbl, active, if state.closures.is_empty() { TEAL } else { RED })).clicked() {
                    state.panel_open = true;
                    state.tab = if active { PanelTab::Plan } else { PanelTab::Closure };
                }
            });
        });
        if !state.panel_open { return; }
        ui.separator();
        egui::ScrollArea::vertical().id_salt("panel_scroll").max_height(max_h - 64.0).auto_shrink([false, true]).show(ui, |ui| match state.tab {
            PanelTab::Plan => show_plan_tab(ui, state),
            PanelTab::Closure => show_closure_tab(ui, state, PLANNER_W - 24.0),
        });
    });

    egui::Area::new("map_toolbar".into()).order(Order::Middle).anchor(Align2::RIGHT_TOP, Vec2::new(-14.0, 14.0)).show(ctx, |ui| {
        card_frame(10, Margin::symmetric(6, 4)).show(ui, |ui| ui.horizontal(|ui| {
            if ui.add(toggle_btn("地名", state.show_labels, TEAL)).clicked() { state.show_labels = !state.show_labels; }
            if ui.add(toggle_btn("路网", state.show_roads, TEAL)).clicked() { state.show_roads = !state.show_roads; }
            if ui.add(toggle_btn("全图", false, TEAL)).clicked() { state.pending_reset = true; }
        }));
    });

    egui::Area::new("zoom_controls".into()).order(Order::Middle).anchor(Align2::RIGHT_BOTTOM, Vec2::new(-14.0, -14.0)).show(ctx, |ui| {
        card_frame(10, Margin::same(3)).show(ui, |ui| {
            ui.set_width(30.0);
            ui.spacing_mut().item_spacing.y = 0.0;
            for (sym, fac, div) in [("+", 1.22, true), ("−", 1.0 / 1.22, false)] {
                let (r, resp) = ui.allocate_exact_size(Vec2::splat(30.0), egui::Sense::click());
                if resp.hovered() { ui.painter().rect_filled(r, 6.0, Color32::from_rgb(241, 245, 249)); }
                draw_centered_glyph(ui.painter(), r.center(), sym, 16.0, SLATE_900);
                if resp.clicked() { vp.zoom_by(fac); }
                if div {
                    let (d, _) = ui.allocate_exact_size(Vec2::new(30.0, 1.0), egui::Sense::hover());
                    ui.painter().line_segment([Pos2::new(d.left() + 4.0, d.center().y), Pos2::new(d.right() - 4.0, d.center().y)], Stroke::new(1.0_f32, Color32::from_rgb(226, 232, 240)));
                }
            }
        });
    });

    show_popup(ctx, state, vp, map_rect);
}

// 路线规划页：出行方式、起终点与途经点编辑、自动最优开关以及结果卡片。
fn show_plan_tab(ui: &mut egui::Ui, state: &mut AppState) {
    let mut changed = false;
    ui.horizontal(|ui| {
        Frame::new().fill(Color32::from_rgb(241, 245, 249)).corner_radius(7).inner_margin(Margin::same(3)).show(ui, |ui| ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 3.0;
            for (lbl, bike) in [("步行", false), ("骑行", true)] {
                let act = state.is_bike == bike;
                let btn = egui::Button::new(RichText::new(lbl).size(12.5).color(if act { Color32::WHITE } else { SLATE_600 }))
                    .fill(if act { TEAL } else { Color32::TRANSPARENT }).stroke(Stroke::NONE).corner_radius(5).min_size(Vec2::new(66.0, 24.0));
                if ui.add(btn).clicked() && !act { (state.is_bike, changed) = (bike, true); }
            }
        }));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            changed |= ui.checkbox(&mut state.prefer_smooth, "无台阶").on_hover_text("避开台阶并优先大路").changed();
        });
    });
    ui.add_space(6.0);

    tinted_box(Color32::from_rgb(248, 250, 252), Color32::from_rgb(226, 232, 240), 10).show(ui, |ui| {
        ui.horizontal(|ui| {
            let stack_h = ui.vertical(|ui| {
                ui.set_width(276.0);
                endpoint_field(ui, state, true);
                for (idx, wp) in state.display_waypoints().to_vec().into_iter().enumerate() {
                    let (pk, name) = (Picker::Waypoint(wp), state.map.name(wp).to_owned());
                    if place_row(ui, state, (AMBER, Some(idx + 1)), "途经点", Some(&name), pk) {
                        let mut next = state.waypoints.clone(); next.retain(|&w| w != wp); state.set_waypoints(next); break;
                    }
                    if state.picker == Some(pk) && let Some(id) = place_dropdown(ui, state) {
                        let mut next = state.waypoints.clone();
                        *next.iter_mut().find(|w| **w == wp).unwrap() = id;
                        state.set_waypoints(next); break;
                    }
                }
                if state.picker == Some(Picker::AddWaypoint) {
                    place_row(ui, state, (AMBER, None), "选择途经点", None, Picker::AddWaypoint);
                    if let Some(id) = place_dropdown(ui, state) { let mut next = state.waypoints.clone(); next.push(id); state.set_waypoints(next); }
                }
                endpoint_field(ui, state, false);
            }).response.rect.height();

            ui.vertical(|ui| {
                ui.add_space(((stack_h - 28.0) * 0.5).max(0.0));
                if swap_btn(ui, state.start.is_some() || state.end.is_some()) {
                    std::mem::swap(&mut state.start, &mut state.end);
                    (state.picker, changed) = (None, true);
                }
            });
        });
        ui.separator();
        ui.horizontal(|ui| {
            if ui.add_enabled(state.waypoints.len() < MAX_WAYPOINTS, egui::Button::new(format!("+ 途经点（{}/{MAX_WAYPOINTS}）", state.waypoints.len())).frame(false)).clicked() {
                state.toggle_picker(Picker::AddWaypoint);
            }
            if (state.start.is_some() || state.end.is_some() || !state.waypoints.is_empty())
                && ui.add(egui::Button::new(RichText::new("清空").color(SLATE_500)).frame(false)).clicked()
            {
                (state.start, state.end, state.route, state.picker) = (None, None, RouteState::Idle, None);
                state.waypoints.clear();
            }
            if state.waypoints.len() > 1 {
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| { changed |= ui.checkbox(&mut state.optimize_order, "自动最优").changed(); });
            }
        });
    });

    if changed { state.recompute(); }
    match state.route.clone() {
        RouteState::Idle => {}
        RouteState::Unreachable => {
            ui.add_space(8.0);
            tinted_box(Color32::from_rgb(254, 242, 242), Color32::from_rgb(254, 202, 202), 8).show(ui, |ui| {
                ui.label(RichText::new("当前通行规则或封路条件下无法到达目的地。").color(RED).size(12.5));
            });
        }
        RouteState::Ready(r) => { ui.add_space(8.0); show_route_card(ui, state, &r); }
    }
}

// 道路管制页：选路查看通行状态、设置单双向封路及管理已封列表。
fn show_closure_tab(ui: &mut egui::Ui, state: &mut AppState, inner_w: f32) {
    let open = state.picker == Some(Picker::Road);
    if select_box(ui, Vec2::new(inner_w, 28.0), open, &state.map.road_label(state.selected_road), false).clicked() {
        state.toggle_picker(Picker::Road);
    }
    if open {
        let items = (0..state.map.roads.len()).map(|i| (i, format!("{}（{}）", state.map.road_label(i), fmt_dist(state.map.roads[i].distance_cm)), state.selected_road == i)).collect();
        if let Some(idx) = searchable_list(ui, &mut state.query, "搜索路段...", 150.0, items) { state.select_road(idx, None); }
    }
    ui.add_space(8.0);
    let idx = state.selected_road;
    let (from, to, dist) = { let r = &state.map.roads[idx]; (r.from, r.to, r.distance_cm) };
    let (fwd, rev) = (state.has_closure(from, to), state.has_closure(to, from));
    let st = if fwd && rev { "双向封闭" } else if fwd || rev { "单向封闭" } else { "正常通行" };

    tinted_box(Color32::from_rgb(248, 250, 252), Color32::from_rgb(226, 232, 240), 8).show(ui, |ui| {
        ui.add(egui::Label::new(RichText::new(state.map.road_label(idx)).strong().size(13.0)).wrap());
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("{} · {}", fmt_dist(dist), state.map.road_spec(idx, true))).size(11.0).color(SLATE_500));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| { ui.label(RichText::new(st).strong().size(11.0).color(if fwd || rev { RED } else { GREEN })); });
        });
        ui.add_space(6.0);
        road_closure_buttons(ui, state, idx);
    });

    if !state.closures.is_empty() {
        ui.add_space(10.0);
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("已封闭（{}）", state.closures.len())).strong().size(12.0));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button("恢复全部").clicked() { state.closures.clear(); state.recompute(); }
            });
        });
        let mut rm = None;
        for &(from, to) in &state.closures {
            if title_close_row(ui, &format!("{} → {}", state.map.name(from), state.map.name(to)), Color32::from_rgb(159, 18, 57), 11.5, None) { rm = Some((from, to)); }
        }
        if let Some(e) = rm { state.set_edges(&[e], false); }
    }
}

// 地图点击快捷弹窗：优先放点击点下方，空间不足翻到上方，并自动避开左侧悬浮面板。
fn show_popup(ctx: &egui::Context, state: &mut AppState, vp: &MapViewport, map_rect: Rect) {
    let Some(popup) = state.popup else { return };
    let (anchor, inner_w, est_h) = match popup { MapPopup::Place(_, pt) => (pt, 240.0_f32, 82.0_f32), MapPopup::Road(_, pt) => (pt, 276.0_f32, 122.0_f32) };
    let (outer_w, screen) = ((inner_w + 24.0).min((map_rect.width() - 28.0).max(180.0)), vp.to_screen(map_rect, anchor));
    let y = if screen.y + 18.0 + est_h <= map_rect.bottom() - 14.0 { (screen.y + 18.0).max(map_rect.top() + 14.0) }
        else { (screen.y - est_h - 14.0).clamp(map_rect.top() + 52.0, (map_rect.bottom() - est_h - 14.0).max(map_rect.top() + 14.0)) };
    let (mut min_x, max_x) = (map_rect.left() + 14.0, (map_rect.right() - outer_w - 14.0).max(map_rect.left() + 14.0));
    if let Some(p) = ctx.memory(|m| m.area_rect(egui::Id::new("floating_planner"))) && y < p.bottom() + 8.0 && y + est_h > p.top() - 8.0 {
        min_x = (p.right() + 10.0).min(max_x);
    }
    let mut close = false;
    floating_card(ctx, "map_popup", Order::Foreground, Pos2::new((screen.x - outer_w * 0.5).clamp(min_x, max_x), y), outer_w, 220.0, |ui| match popup {
        MapPopup::Place(id, _) => {
            let (name, stop) = (state.map.places[id as usize].name.clone(), state.map.places[id as usize].stop_minutes);
            let (is_s, is_e, is_w) = (state.start == Some(id), state.end == Some(id), state.waypoints.contains(&id));
            let badge = (stop > 0).then(|| format!("停留 {stop}分"));
            if title_close_row(ui, &name, SLATE_900, 13.0, badge.as_deref()) { close = true; }
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                if ui.add(toggle_btn(if is_s { "取消起点" } else { "设为起点" }, is_s, GREEN)).clicked() { state.set_endpoint(true, (!is_s).then_some(id)); close = true; }
                if ui.add(toggle_btn(if is_e { "取消终点" } else { "设为终点" }, is_e, RED)).clicked() { state.set_endpoint(false, (!is_e).then_some(id)); close = true; }
                if ui.add(toggle_btn(if is_w { "移除途经" } else { "+ 途经" }, is_w, AMBER)).clicked() {
                    let mut next = state.waypoints.clone();
                    if is_w { next.retain(|&w| w != id); } else { next.push(id); }
                    state.set_waypoints(next); close = true;
                }
            });
        }
        MapPopup::Road(idx, _) => {
            if title_close_row(ui, &state.map.road_label(idx), SLATE_900, 13.0, None) { close = true; }
            ui.label(RichText::new(format!("{} · {}", fmt_dist(state.map.roads[idx].distance_cm), state.map.road_spec(idx, true))).size(11.0).color(SLATE_500));
            ui.add_space(6.0);
            road_closure_buttons(ui, state, idx);
        }
    });
    if close { state.popup = None; }
}

// 双向全封时只高亮“恢复双向”，单向封路时高亮对应方向的按钮。
fn road_closure_buttons(ui: &mut egui::Ui, state: &mut AppState, idx: usize) {
    let (from, to) = (state.map.roads[idx].from, state.map.roads[idx].to);
    let (fwd, rev) = (state.has_closure(from, to), state.has_closure(to, from));
    let (both, fl, tl) = (fwd && rev, state.map.short(from).to_owned(), state.map.short(to).to_owned());
    let (ef, er) = ((from, to), (to, from));
    ui.horizontal_wrapped(|ui| {
        if ui.add(toggle_btn(if both { "恢复双向" } else { "双向封路" }, both, RED)).clicked() { state.set_edges(&[ef, er], !both); }
        if ui.add(toggle_btn(&format!("{fl} →"), fwd && !both, RED)).clicked() { state.set_edges(&[ef], !fwd); }
        if ui.add(toggle_btn(&format!("{tl} →"), rev && !both, RED)).clicked() { state.set_edges(&[er], !rev); }
    });
}

fn title_close_row(ui: &mut egui::Ui, title: &str, color: Color32, size: f32, tag: Option<&str>) -> bool {
    let mut clicked = false;
    ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
        if ui.small_button("×").clicked() { clicked = true; }
        if let Some(t) = tag { ui.label(RichText::new(t).size(11.0).color(AMBER)); }
        ui.with_layout(egui::Layout::left_to_right(egui::Align::Center), |ui| {
            ui.add(egui::Label::new(RichText::new(title).size(size).color(color).strong()).truncate());
        });
    }));
    clicked
}

fn endpoint_field(ui: &mut egui::Ui, state: &mut AppState, is_start: bool) {
    let (dot, hint, cur, pk) = if is_start { (GREEN, "起点", state.start, Picker::Start) } else { (RED, "终点", state.end, Picker::End) };
    let name = cur.map(|id| state.map.name(id).to_owned());
    if place_row(ui, state, (dot, None), hint, name.as_deref(), pk) { state.set_endpoint(is_start, None); }
    if state.picker == Some(pk) && let Some(id) = place_dropdown(ui, state) { state.set_endpoint(is_start, Some(id)); }
}

fn place_row(ui: &mut egui::Ui, state: &mut AppState, badge: (Color32, Option<usize>), hint: &str, value: Option<&str>, pk: Picker) -> bool {
    let (mut clear, allow_clear) = (false, value.is_some());
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = 6.0;
        let (br, _) = ui.allocate_exact_size(Vec2::new(16.0, ROW_H), egui::Sense::hover());
        let (c, dot) = (br.center(), badge.0);
        if let Some(n) = badge.1 { ui.painter().circle_filled(c, 7.5, dot); draw_centered_glyph(ui.painter(), c, &n.to_string(), 10.0, Color32::WHITE); }
        else { ui.painter().circle_filled(c, 7.5, Color32::from_rgba_unmultiplied(dot.r(), dot.g(), dot.b(), 38)); ui.painter().circle_filled(c, 4.6, dot); }
        if select_box(ui, Vec2::new(if allow_clear { 222.0 } else { 248.0 }, ROW_H), state.picker == Some(pk), value.unwrap_or(hint), value.is_none()).clicked() {
            state.toggle_picker(pk);
        }
        if allow_clear {
            let (xr, xresp) = ui.allocate_exact_size(Vec2::new(20.0, ROW_H), egui::Sense::click());
            if xresp.hovered() { ui.painter().rect_filled(xr.shrink2(Vec2::new(0.0, 3.0)), 4.0, Color32::from_rgb(226, 232, 240)); }
            draw_centered_glyph(ui.painter(), xr.center(), "×", 12.0, SLATE_500);
            clear = xresp.clicked();
        }
    });
    clear
}

fn place_dropdown(ui: &mut egui::Ui, state: &mut AppState) -> Option<u32> {
    let items = state.map.poi_ids.iter().map(|&id| (id, state.map.name(id).to_owned(), false)).collect();
    searchable_list(ui, &mut state.query, "输入关键词筛选...", 135.0, items)
}

// 仅在至少选了起点或终点时可点，禁用态仍保留悬停提示。
fn swap_btn(ui: &mut egui::Ui, enabled: bool) -> bool {
    let (r, resp) = ui.allocate_exact_size(Vec2::new(26.0, 28.0), if enabled { egui::Sense::click() } else { egui::Sense::hover() });
    let fill = if enabled && resp.hovered() { Color32::from_rgb(226, 232, 240) } else { Color32::from_rgb(241, 245, 249) };
    let border = if enabled && resp.hovered() { SLATE_400 } else { Color32::from_rgb(203, 213, 225) };
    let (p, c, st) = (ui.painter(), r.center(), Stroke::new(1.4_f32, if enabled { SLATE_600 } else { SLATE_400 }));
    p.rect(r, 6.0, fill, Stroke::new(1.0_f32, border), egui::StrokeKind::Inside);
    let (lx, rx, t, b) = (c.x - 3.4, c.x + 3.4, c.y - 5.2, c.y + 5.2);
    for seg in [[Pos2::new(lx, b), Pos2::new(lx, t)], [Pos2::new(lx - 2.6, t + 2.8), Pos2::new(lx, t)], [Pos2::new(lx + 2.6, t + 2.8), Pos2::new(lx, t)],
                [Pos2::new(rx, t), Pos2::new(rx, b)], [Pos2::new(rx - 2.6, b - 2.8), Pos2::new(rx, b)], [Pos2::new(rx + 2.6, b - 2.8), Pos2::new(rx, b)]] {
        p.line_segment(seg, st);
    }
    resp.on_hover_text("交换起终点").clicked()
}

// 路线摘要卡与可折叠分段明细；“清除”会在当帧清空起终点，因此下方用 if let 防护。
fn show_route_card(ui: &mut egui::Ui, state: &mut AppState, route: &PlannedRoute) {
    tinted_box(Color32::from_rgb(240, 253, 250), Color32::from_rgb(153, 246, 228), 10).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(RichText::new(fmt_dur(route.travel_time + route.waypoint_stop_time * 60)).strong().size(20.0).color(SLATE_900));
            ui.label(RichText::new(fmt_dist(route.total_distance)).strong().size(12.0).color(Color32::from_rgb(29, 78, 216)));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.small_button("清除").clicked() { (state.start, state.end, state.route) = (None, None, RouteState::Idle); }
                if ui.small_button("聚焦").clicked() { state.pending_focus = true; }
            });
        });
        if let (Some(s), Some(e)) = (state.start, state.end) {
            let chain = std::iter::once(s).chain(route.ordered_waypoints.iter().copied()).chain(std::iter::once(e)).map(|id| state.map.name(id)).collect::<Vec<_>>().join(" → ");
            ui.label(RichText::new(chain).size(12.0).color(SLATE_600));
        }
        if route.waypoint_stop_time > 0 {
            ui.separator();
            ui.horizontal(|ui| {
                ui.label(RichText::new(format!("在途 {}", fmt_dur(route.travel_time))).size(12.0).color(SLATE_500));
                ui.label(RichText::new(format!("停留 {} 分钟", route.waypoint_stop_time)).size(12.0).color(AMBER));
            });
        }
    });
    ui.add_space(6.0);
    if route.segments.is_empty() { ui.label(RichText::new("已在目的地").size(12.0).color(SLATE_500)); } else {
        egui::CollapsingHeader::new(format!("路线明细（{} 段）", route.segments.len())).id_salt("route_steps").show(ui, |ui| {
            for s in &route.segments {
                let r = &state.map.roads[s.road as usize];
                ui.label(RichText::new(format!("{} → {}", state.map.name(s.from), state.map.name(s.to))).size(12.0).strong());
                ui.label(RichText::new(format!("{} · {} · {}", fmt_dist(r.distance_cm), fmt_dur(r.travel_time(state.is_bike)), state.map.road_spec(s.road as usize, false))).size(11.0).color(if r.has_stairs { AMBER } else { SLATE_500 }));
            }
        });
    }
}
