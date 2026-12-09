// 地图视口子模块：负责地图与屏幕坐标换算、缩放、聚焦以及随画布尺寸自动适配全图。

use eframe::egui::{Pos2, Rect, Vec2};

const MAP_BOUNDS: Rect = Rect::from_min_max(Pos2::ZERO, Pos2::new(1491.0, 1260.0));

pub struct MapViewport {
    pub center: Pos2,
    pub zoom: f32,
    auto_fit: bool,
    last_canvas_rect: Option<Rect>,
}

impl Default for MapViewport {
    fn default() -> Self {
        Self { center: MAP_BOUNDS.center(), zoom: 0.72, auto_fit: true, last_canvas_rect: None }
    }
}

impl MapViewport {
    // 处于自动全图态时，首次渲染或窗口尺寸变化都会重新居中适配完整底图。
    pub fn sync_auto_fit(&mut self, canvas_rect: Rect) {
        if self.auto_fit && canvas_rect.width() > 20.0 && canvas_rect.height() > 20.0 && self.last_canvas_rect != Some(canvas_rect) {
            self.fit_bounds(canvas_rect, MAP_BOUNDS);
            self.last_canvas_rect = Some(canvas_rect);
        }
    }

    pub fn reset(&mut self, canvas_rect: Rect) {
        self.auto_fit = true;
        self.last_canvas_rect = None;
        self.sync_auto_fit(canvas_rect);
    }

    pub fn fit_points(&mut self, canvas_rect: Rect, map_points: &[[f32; 2]]) {
        if map_points.len() < 2 { return; }
        let positions: Vec<Pos2> = map_points.iter().map(|&point| Pos2::from(point)).collect();
        self.auto_fit = false;
        self.fit_bounds(canvas_rect, Rect::from_points(&positions));
    }

    pub fn pan(&mut self, screen_delta: Vec2) {
        self.auto_fit = false;
        self.center -= screen_delta / self.zoom;
    }

    pub fn zoom_by(&mut self, zoom_factor: f32) {
        self.auto_fit = false;
        self.zoom = (self.zoom * zoom_factor).clamp(0.2, 3.6);
    }

    // 以指定屏幕坐标对应的地图点为锚点缩放，缩放前后指针下地图坐标不变。
    pub fn zoom_at(&mut self, canvas_rect: Rect, screen_pos: Pos2, zoom_factor: f32) {
        let before_point = self.to_map(canvas_rect, screen_pos);
        self.zoom_by(zoom_factor);
        let after_point = self.to_map(canvas_rect, screen_pos);
        self.center += Vec2::new(before_point[0] - after_point[0], before_point[1] - after_point[1]);
    }

    // 把包围盒留白缩放到当前画布区域内并严格居中。
    fn fit_bounds(&mut self, canvas_rect: Rect, bounds: Rect) {
        let usable_width = (canvas_rect.width() - 32.0).max(120.0);
        let usable_height = (canvas_rect.height() - 32.0).max(120.0);
        self.zoom = (usable_width / bounds.width().max(80.0))
            .min(usable_height / bounds.height().max(80.0))
            .clamp(0.2, 2.2);
        self.center = bounds.center();
    }

    pub fn to_screen(&self, canvas_rect: Rect, map_point: [f32; 2]) -> Pos2 {
        canvas_rect.center() + (Pos2::from(map_point) - self.center) * self.zoom
    }

    pub fn to_map(&self, canvas_rect: Rect, screen_pos: Pos2) -> [f32; 2] {
        let map_pos = self.center + (screen_pos - canvas_rect.center()) / self.zoom;
        [map_pos.x, map_pos.y]
    }
}
