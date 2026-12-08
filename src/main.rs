// 程序入口：加载底图纹理，每帧串联地图画布、点击事件、视口聚焦与悬浮面板。

mod ffi;
mod map;
mod state;
mod ui;

use eframe::egui::{self, ColorImage, Frame, TextureHandle, TextureOptions};
use map::CAMPUS_SATELLITE_IMAGE;
use state::{AppState, MapPopup};
use ui::canvas::{MapClick, show_map_canvas};
use ui::configure_theme_and_fonts;
use ui::overlay::{PLANNER_PANEL_WIDTH, show_overlays};
use ui::viewport::MapViewport;

struct NavApp {
    state: AppState,
    map_texture: TextureHandle,
    viewport: MapViewport,
}

impl eframe::App for NavApp {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        // 左侧面板展开时把居中区域往右让出面板宽度，避免路线被挡住。
        let panel_left_inset = if self.state.panel_open { PLANNER_PANEL_WIDTH + 18.0 } else { 0.0 };
        let (map_rect, map_click) = egui::CentralPanel::default()
            .frame(Frame::NONE)
            .show(ctx, |ui| show_map_canvas(ui, &mut self.viewport, &self.map_texture, &self.state, panel_left_inset))
            .inner;
        match map_click {
            MapClick::Poi(place_id, map_point) => {
                (self.state.active_popup, self.state.active_picker) = (Some(MapPopup::Place(place_id, map_point)), None);
            }
            MapClick::Road(road_index, map_point) => self.state.select_road(road_index, Some(map_point)),
            MapClick::Blank => (self.state.active_popup, self.state.active_picker) = (None, None),
            MapClick::None => {}
        }
        // 面板里的“全图 / 聚焦”只置标志位，等拿到本帧画布区域后再执行视口调整。
        if std::mem::take(&mut self.state.should_reset_viewport) {
            self.viewport.reset(map_rect, panel_left_inset);
        }
        if std::mem::take(&mut self.state.should_focus_route) && let Some(route) = self.state.active_route() {
            self.viewport.fit_points(map_rect, &self.state.map.route_polyline(route), panel_left_inset);
        }
        show_overlays(ctx, &mut self.state, &mut self.viewport, map_rect);
    }
}

fn main() -> eframe::Result<()> {
    let native_options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1280.0, 820.0])
            .with_min_inner_size([640.0, 480.0])
            .with_title("河海大学常州校区校园导航"),
        ..Default::default()
    };
    eframe::run_native("河海大学常州校区校园导航", native_options, Box::new(|creation_ctx| {
        configure_theme_and_fonts(&creation_ctx.egui_ctx);
        let rgba_image = image::load_from_memory(CAMPUS_SATELLITE_IMAGE).expect("底图解码失败").to_rgba8();
        let color_image = ColorImage::from_rgba_unmultiplied([rgba_image.width() as usize, rgba_image.height() as usize], rgba_image.as_raw());
        let map_texture = creation_ctx.egui_ctx.load_texture("campus", color_image, TextureOptions::LINEAR);
        Ok(Box::new(NavApp { state: AppState::new(), map_texture, viewport: MapViewport::default() }))
    }))
}
