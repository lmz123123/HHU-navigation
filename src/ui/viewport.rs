// 地图视口：负责地图与屏幕坐标换算、缩放、聚焦以及避让左侧悬浮面板的居中对齐。

use eframe::egui::{Pos2, Rect};

const CAMPUS_BOUNDS: Rect = Rect::from_min_max(Pos2::new(110.0, 30.0), Pos2::new(1460.0, 1210.0));

pub struct MapViewport {
    pub center: Pos2,
    pub zoom: f32,
    pub initialized: bool,
}

impl Default for MapViewport {
    fn default() -> Self {
        Self { center: Pos2::new(785.0, 640.0), zoom: 0.72, initialized: false }
    }
}

impl MapViewport {
    pub fn reset(&mut self, canvas_rect: Rect, left_inset: f32) {
        self.fit_bounds(canvas_rect, CAMPUS_BOUNDS, left_inset);
        self.initialized = true;
    }

    pub fn fit_points(&mut self, canvas_rect: Rect, map_points: &[[f32; 2]], left_inset: f32) {
        if map_points.len() < 2 { return; }
        let positions: Vec<Pos2> = map_points.iter().map(|&point| Pos2::from(point)).collect();
        self.fit_bounds(canvas_rect, Rect::from_points(&positions), left_inset);
    }

    // 把包围盒缩放到可见区域内，并将中心向左微移半个侧栏宽度以避让左侧悬浮面板。
    fn fit_bounds(&mut self, canvas_rect: Rect, bounds: Rect, left_inset: f32) {
        let usable_width = (canvas_rect.width() - left_inset - 56.0).max(200.0);
        let usable_height = (canvas_rect.height() - 88.0).max(200.0);
        self.zoom = (usable_width / bounds.width().max(80.0))
            .min(usable_height / bounds.height().max(80.0))
            .clamp(0.2, 2.2);
        let bounds_center = bounds.center();
        self.center = Pos2::new(bounds_center.x - left_inset * 0.5 / self.zoom, bounds_center.y);
    }

    pub fn zoom_by(&mut self, zoom_factor: f32) {
        self.zoom = (self.zoom * zoom_factor).clamp(0.2, 3.6);
    }

    pub fn to_screen(&self, canvas_rect: Rect, map_point: [f32; 2]) -> Pos2 {
        canvas_rect.center() + (Pos2::from(map_point) - self.center) * self.zoom
    }

    pub fn to_map(&self, canvas_rect: Rect, screen_pos: Pos2) -> [f32; 2] {
        let map_pos = self.center + (screen_pos - canvas_rect.center()) / self.zoom;
        [map_pos.x, map_pos.y]
    }
}
