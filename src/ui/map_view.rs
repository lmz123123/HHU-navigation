// 右侧地图区域：自持有底图纹理、视口与点击弹窗状态，只读投影 NavigationState 并产出点击动作。

mod canvas;
mod popup;
mod viewport;
mod zoom_controls;

use crate::domain::ffi::PlannedRoute;
use crate::domain::map::CampusMap;
use crate::domain::navigation::{NavAction, NavigationState};
use crate::ui::ViewportAction;
use canvas::MapClick;
use eframe::egui::{self, ColorImage, Frame, TextureHandle, TextureOptions};
use itertools::{Either, Itertools};
use viewport::MapViewport;

const CAMPUS_SATELLITE_IMAGE: &[u8] = include_bytes!("../../assets/campus-satellite.jpg");

// 按每段实际行进方向拼接道路折线，相邻段衔接处去重，供路线绘制与聚焦使用。
fn route_polyline(map: &CampusMap, route: &PlannedRoute) -> Vec<[f32; 2]> {
    route.segments.iter().flat_map(|segment| {
        let road = &map.roads[segment.road as usize];
        if segment.from == road.from { Either::Left(road.points.iter().copied()) } else { Either::Right(road.points.iter().rev().copied()) }
    }).dedup().collect()
}

// 地图上的可交互命中对象，统一复用于悬停提示、左键点击与快捷弹窗。
#[derive(Clone, Copy)]
enum MapHit {
    Place(u32, [f32; 2]),
    Road(usize, [f32; 2]),
}

#[derive(Default, Clone, Copy)]
pub struct MapViewOutput {
    pub nav_action: Option<NavAction>,
    pub clicked_map: bool,
}

pub struct MapView {
    map_texture: TextureHandle,
    viewport: MapViewport,
    active_popup: Option<MapHit>,
}

impl MapView {
    pub fn new(ctx: &egui::Context) -> Self {
        let rgba_image = image::load_from_memory(CAMPUS_SATELLITE_IMAGE).expect("底图解码失败").to_rgba8();
        let color_image = ColorImage::from_rgba_unmultiplied([rgba_image.width() as usize, rgba_image.height() as usize], rgba_image.as_raw());
        let map_texture = ctx.load_texture("campus", color_image, TextureOptions::LINEAR);
        Self { map_texture, viewport: MapViewport::default(), active_popup: None }
    }

    pub fn show(&mut self, ctx: &egui::Context, nav: &NavigationState, viewport_action: Option<ViewportAction>) -> MapViewOutput {
        // 若侧栏切换了选中路段，自动关闭指向旧路段的弹窗。
        if matches!(self.active_popup, Some(MapHit::Road(popup_road, _)) if nav.selected_road_index != Some(popup_road)) {
            self.active_popup = None;
        }

        let (map_rect, map_click) = egui::CentralPanel::default()
            .frame(Frame::NONE)
            .show(ctx, |ui| canvas::show(ui, &mut self.viewport, &self.map_texture, nav))
            .inner;

        let mut output = match map_click {
            MapClick::Hit(hit) => {
                self.active_popup = Some(hit);
                let nav_action = match hit {
                    MapHit::Road(road_index, _) => Some(NavAction::SelectRoad(Some(road_index))),
                    MapHit::Place(..) => None,
                };
                MapViewOutput { nav_action, clicked_map: true }
            }
            MapClick::Blank => {
                self.active_popup = None;
                MapViewOutput { nav_action: Some(NavAction::SelectRoad(None)), clicked_map: true }
            }
            MapClick::None => MapViewOutput::default(),
        };

        // 响应侧栏发出的“全图 / 聚焦”视口动作。
        match viewport_action {
            Some(ViewportAction::Reset) => self.viewport.reset(map_rect),
            Some(ViewportAction::FocusRoute) => {
                if let Some(route) = nav.active_route() {
                    self.viewport.fit_points(map_rect, &route_polyline(&nav.map, route));
                }
            }
            None => {}
        }

        zoom_controls::show(ctx, &mut self.viewport);
        output.nav_action = output.nav_action.or(popup::show(ctx, nav, &mut self.active_popup, &self.viewport, map_rect));
        output
    }
}
