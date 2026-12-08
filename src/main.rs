// 程序入口：加载底图纹理，每帧串联地图画布、点击事件、视口聚焦与悬浮面板。

mod ffi;
mod map;
mod state;
mod ui;

use eframe::egui::{self, ColorImage, Frame, TextureHandle, TextureOptions};
use map::MAP_IMAGE;
use state::{AppState, MapPopup};
use ui::canvas::{MapClick, MapViewport, show_map_canvas};
use ui::panel::{PLANNER_W, show_panels};
use ui::setup_style_and_font;

struct NavApp {
    state: AppState,
    tex: TextureHandle,
    vp: MapViewport,
}

impl eframe::App for NavApp {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        // 左侧面板展开时把居中区域往右让出面板宽度，避免路线被挡住。
        let left_inset = if self.state.panel_open { PLANNER_W + 18.0 } else { 0.0 };
        let (map_rect, click) = egui::CentralPanel::default().frame(Frame::NONE).show(ctx, |ui| {
            show_map_canvas(ui, &mut self.vp, &self.tex, &self.state, left_inset)
        }).inner;
        match click {
            MapClick::Poi(id, pt) => (self.state.popup, self.state.picker) = (Some(MapPopup::Place(id, pt)), None),
            MapClick::Road(idx, pt) => self.state.select_road(idx, Some(pt)),
            MapClick::Blank => (self.state.popup, self.state.picker) = (None, None),
            MapClick::None => {}
        }
        // 面板里的“全图 / 聚焦”只置标志位，等拿到本帧画布区域后再执行视口调整。
        if std::mem::take(&mut self.state.pending_reset) { self.vp.reset(map_rect, left_inset); }
        if std::mem::take(&mut self.state.pending_focus) && let Some(r) = self.state.active_route() {
            self.vp.fit_points(map_rect, &self.state.map.route_polyline(r), left_inset);
        }
        show_panels(ctx, &mut self.state, &mut self.vp, map_rect);
    }
}

fn main() -> eframe::Result<()> {
    let opts = eframe::NativeOptions { viewport: egui::ViewportBuilder::default().with_inner_size([1280.0, 820.0]).with_min_inner_size([640.0, 480.0]).with_title("河海大学常州校区校园导航"), ..Default::default() };
    eframe::run_native("河海大学常州校区校园导航", opts, Box::new(|cc| {
        setup_style_and_font(&cc.egui_ctx);
        let img = image::load_from_memory(MAP_IMAGE).expect("底图解码失败").to_rgba8();
        let tex = cc.egui_ctx.load_texture("campus", ColorImage::from_rgba_unmultiplied([img.width() as usize, img.height() as usize], img.as_raw()), TextureOptions::LINEAR);
        Ok(Box::new(NavApp { state: AppState::new(), tex, vp: MapViewport::default() }))
    }))
}
