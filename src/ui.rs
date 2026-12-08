// 通用 UI 组件与主题初始化：色板、悬浮卡片、可搜索下拉框和中文字体加载。

pub mod canvas;
pub mod panel;

use eframe::egui::{
    self, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Frame, Id, Margin, Order, Pos2, Rect,
    RichText, Shadow, Stroke, Vec2,
};

pub const TEAL: Color32 = Color32::from_rgb(15, 118, 110);
pub const GREEN: Color32 = Color32::from_rgb(5, 150, 105);
pub const RED: Color32 = Color32::from_rgb(220, 38, 38);
pub const AMBER: Color32 = Color32::from_rgb(217, 119, 6);
pub const SLATE_900: Color32 = Color32::from_rgb(15, 23, 42);
pub const SLATE_600: Color32 = Color32::from_rgb(71, 85, 105);
pub const SLATE_500: Color32 = Color32::from_rgb(100, 116, 139);
pub const SLATE_400: Color32 = Color32::from_rgb(148, 163, 184);

// 按字形实际墨迹包围盒居中，避免不同字体基线偏移导致符号偏心。
pub fn draw_centered_glyph(p: &egui::Painter, center: Pos2, text: &str, size: f32, color: Color32) {
    let g = p.layout_no_wrap(text.to_owned(), FontId::proportional(size), color);
    let ink = if g.mesh_bounds.is_positive() { g.mesh_bounds.center().to_vec2() } else { g.size() * 0.5 };
    p.galley(center - ink, g, color);
}

pub fn toggle_btn(label: &str, active: bool, accent: Color32) -> egui::Button<'static> {
    egui::Button::new(RichText::new(label.to_owned()).size(12.0).color(if active { Color32::WHITE } else { accent }))
        .fill(if active { accent } else { Color32::WHITE })
}

pub fn tinted_box(fill: Color32, border: Color32, r: u8) -> Frame {
    Frame::new().fill(fill).stroke(Stroke::new(1.0_f32, border)).corner_radius(r).inner_margin(Margin::same(8))
}

pub fn card_frame(r: u8, margin: Margin) -> Frame {
    Frame::new().fill(Color32::WHITE).stroke(Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(15, 23, 42, 26)))
        .corner_radius(CornerRadius::same(r)).inner_margin(margin)
        .shadow(Shadow { offset: [0, 6], blur: 20, spread: 0, color: Color32::from_rgba_unmultiplied(15, 23, 42, 32) })
}

pub fn floating_card(ctx: &egui::Context, id: &str, order: Order, pos: Pos2, w: f32, max_h: f32, body: impl FnOnce(&mut egui::Ui)) {
    egui::Area::new(Id::new(id)).order(order).fixed_pos(pos).constrain(false).fade_in(false).show(ctx, |ui| {
        ui.scope_builder(egui::UiBuilder::new().max_rect(Rect::from_min_size(pos, Vec2::new(w, max_h))), |ui| {
            card_frame(14, Margin::same(12)).show(ui, |ui| { ui.set_width((w - 24.0).max(120.0)); body(ui); });
        });
    });
}

pub fn select_box(ui: &mut egui::Ui, size: Vec2, open: bool, text: &str, muted: bool) -> egui::Response {
    let (rect, resp) = ui.allocate_exact_size(size, egui::Sense::click());
    let border = if open { TEAL } else if resp.hovered() { SLATE_400 } else { Color32::from_rgb(203, 213, 225) };
    ui.painter().rect(rect, 6.0, Color32::WHITE, Stroke::new(1.0_f32, border), egui::StrokeKind::Inside);
    let col = if muted { SLATE_400 } else { SLATE_900 };
    let g = ui.painter().layout_no_wrap(text.to_owned(), FontId::proportional(12.5), col);
    ui.painter().with_clip_rect(rect.shrink2(Vec2::new(6.0, 2.0))).galley(Pos2::new(rect.left() + 8.0, rect.center().y - g.size().y * 0.5), g, col);
    resp
}

// 带实时关键词过滤的滚动选项列表，供选地点和选路段复用。
pub fn searchable_list<T: Copy>(ui: &mut egui::Ui, q: &mut String, hint: &str, h: f32, items: Vec<(T, String, bool)>) -> Option<T> {
    let mut picked = None;
    tinted_box(Color32::WHITE, Color32::from_rgb(203, 213, 225), 6).show(ui, |ui| {
        ui.add(egui::TextEdit::singleline(q).hint_text(hint).desired_width(f32::INFINITY));
        let kw = q.trim().to_lowercase();
        egui::ScrollArea::vertical().max_height(h).show(ui, |ui| {
            let mut hits = 0;
            for (v, lbl, sel) in items {
                if kw.is_empty() || lbl.to_lowercase().contains(&kw) {
                    hits += 1;
                    if ui.selectable_label(sel, lbl).clicked() { picked = Some(v); }
                }
            }
            if hits == 0 { ui.label(RichText::new("无匹配项").color(SLATE_400).size(12.0)); }
        });
    });
    picked
}

// 切浅色主题并按常见路径或 fc-match 查找系统中文字体注入 egui。
pub fn setup_style_and_font(ctx: &egui::Context) {
    let mut v = egui::Visuals::light();
    (v.selection.bg_fill, v.selection.stroke) = (TEAL, Stroke::new(1.0_f32, Color32::WHITE));
    ctx.set_visuals(v);
    const PATHS: &[&str] = &["/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", "C:\\Windows\\Fonts\\msyh.ttc", "/System/Library/Fonts/PingFang.ttc"];
    let bytes = PATHS.iter().find_map(|p| std::fs::read(p).ok()).or_else(|| {
        let out = std::process::Command::new("fc-match").args(["--format=%{file}", ":lang=zh-cn"]).output().ok()?;
        std::fs::read(std::str::from_utf8(&out.stdout).ok()?.trim()).ok()
    });
    if let Some(data) = bytes {
        let mut fonts = FontDefinitions::default();
        fonts.font_data.insert("cjk".into(), FontData::from_owned(data).into());
        fonts.families.entry(FontFamily::Proportional).or_default().insert(0, "cjk".into());
        fonts.families.entry(FontFamily::Monospace).or_default().push("cjk".into());
        ctx.set_fonts(fonts);
    }
}
