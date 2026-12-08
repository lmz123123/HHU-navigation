// 通用 UI 组件与主题初始化：色板、悬浮卡片、可搜索下拉框、中文字体与 Phosphor 图标加载。

pub mod canvas;
pub mod closure_tab;
pub mod overlay;
pub mod plan_tab;
pub mod popup;
pub mod route_card;
pub mod viewport;

use eframe::egui::{
    self, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Frame, Id, Margin, Order, Pos2, Rect,
    RichText, Shadow, Stroke, Vec2,
};
use egui_phosphor::{Variant, regular};

pub const TEAL: Color32 = Color32::from_rgb(15, 118, 110);
pub const GREEN: Color32 = Color32::from_rgb(5, 150, 105);
pub const RED: Color32 = Color32::from_rgb(220, 38, 38);
pub const AMBER: Color32 = Color32::from_rgb(217, 119, 6);
pub const SLATE_900: Color32 = Color32::from_rgb(15, 23, 42);
pub const SLATE_600: Color32 = Color32::from_rgb(71, 85, 105);
pub const SLATE_500: Color32 = Color32::from_rgb(100, 116, 139);
pub const SLATE_400: Color32 = Color32::from_rgb(148, 163, 184);

// 按字形实际墨迹包围盒居中，避免不同字体基线偏移导致符号偏心。
pub fn draw_centered_glyph(painter: &egui::Painter, center: Pos2, text: &str, font_size: f32, color: Color32) {
    let galley = painter.layout_no_wrap(text.to_owned(), FontId::proportional(font_size), color);
    let ink_center_offset = if galley.mesh_bounds.is_positive() {
        galley.mesh_bounds.center().to_vec2()
    } else {
        galley.size() * 0.5
    };
    painter.galley(center - ink_center_offset, galley, color);
}

pub fn toggle_button(label: &str, is_active: bool, accent_color: Color32) -> egui::Button<'static> {
    let text_color = if is_active { Color32::WHITE } else { accent_color };
    let fill_color = if is_active { accent_color } else { Color32::WHITE };
    egui::Button::new(RichText::new(label.to_owned()).size(12.0).color(text_color)).fill(fill_color)
}

pub fn tinted_box(fill_color: Color32, border_color: Color32, corner_radius: u8) -> Frame {
    Frame::new()
        .fill(fill_color)
        .stroke(Stroke::new(1.0_f32, border_color))
        .corner_radius(corner_radius)
        .inner_margin(Margin::same(8))
}

pub fn card_frame(corner_radius: u8, margin: Margin) -> Frame {
    Frame::new()
        .fill(Color32::WHITE)
        .stroke(Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(15, 23, 42, 26)))
        .corner_radius(CornerRadius::same(corner_radius))
        .inner_margin(margin)
        .shadow(Shadow { offset: [0, 6], blur: 20, spread: 0, color: Color32::from_rgba_unmultiplied(15, 23, 42, 32) })
}

pub fn floating_card(
    ctx: &egui::Context,
    id: &str,
    order: Order,
    position: Pos2,
    width: f32,
    max_height: f32,
    body: impl FnOnce(&mut egui::Ui),
) {
    egui::Area::new(Id::new(id)).order(order).fixed_pos(position).constrain(false).fade_in(false).show(ctx, |ui| {
        ui.scope_builder(egui::UiBuilder::new().max_rect(Rect::from_min_size(position, Vec2::new(width, max_height))), |ui| {
            card_frame(14, Margin::same(12)).show(ui, |ui| {
                ui.set_width((width - 24.0).max(120.0));
                body(ui);
            });
        });
    });
}

pub fn select_box(ui: &mut egui::Ui, size: Vec2, is_open: bool, text: &str, is_placeholder: bool) -> egui::Response {
    let (rect, response) = ui.allocate_exact_size(size, egui::Sense::click());
    let border_color = if is_open { TEAL } else if response.hovered() { SLATE_400 } else { Color32::from_rgb(203, 213, 225) };
    ui.painter().rect(rect, 6.0, Color32::WHITE, Stroke::new(1.0_f32, border_color), egui::StrokeKind::Inside);
    let text_color = if is_placeholder { SLATE_400 } else { SLATE_900 };
    let galley = ui.painter().layout_no_wrap(text.to_owned(), FontId::proportional(12.5), text_color);
    let text_pos = Pos2::new(rect.left() + 8.0, rect.center().y - galley.size().y * 0.5);
    ui.painter().with_clip_rect(rect.shrink2(Vec2::new(6.0, 2.0))).galley(text_pos, galley, text_color);
    response
}

// 带实时关键词过滤的滚动选项列表，供选地点和选路段复用。
pub fn searchable_list<T: Copy>(
    ui: &mut egui::Ui,
    query: &mut String,
    hint: &str,
    max_height: f32,
    items: Vec<(T, String, bool)>,
) -> Option<T> {
    let mut picked_value = None;
    tinted_box(Color32::WHITE, Color32::from_rgb(203, 213, 225), 6).show(ui, |ui| {
        ui.add(egui::TextEdit::singleline(query).hint_text(hint).desired_width(f32::INFINITY));
        let keyword = query.trim().to_lowercase();
        egui::ScrollArea::vertical().max_height(max_height).show(ui, |ui| {
            let mut match_count = 0;
            for (value, label, is_selected) in items {
                if keyword.is_empty() || label.to_lowercase().contains(&keyword) {
                    match_count += 1;
                    if ui.selectable_label(is_selected, label).clicked() {
                        picked_value = Some(value);
                    }
                }
            }
            if match_count == 0 {
                ui.label(RichText::new("无匹配项").color(SLATE_400).size(12.0));
            }
        });
    });
    picked_value
}

// 左侧标题（超长省略）+ 可选标签 + 右侧关闭按钮，供封路清单和弹窗共用。
pub fn title_close_row(ui: &mut egui::Ui, title: &str, color: Color32, font_size: f32, badge_text: Option<&str>) -> bool {
    let mut close_clicked = false;
    ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
        if ui.small_button(regular::X).clicked() { close_clicked = true; }
        if let Some(badge) = badge_text { ui.label(RichText::new(badge).size(11.0).color(AMBER)); }
        ui.with_layout(egui::Layout::left_to_right(egui::Align::Center), |ui| {
            ui.add(egui::Label::new(RichText::new(title).size(font_size).color(color).strong()).truncate());
        });
    }));
    close_clicked
}

// 切浅色主题，并把系统中文字体与 Phosphor 图标字体注入 egui。
pub fn configure_theme_and_fonts(ctx: &egui::Context) {
    let mut visuals = egui::Visuals::light();
    (visuals.selection.bg_fill, visuals.selection.stroke) = (TEAL, Stroke::new(1.0_f32, Color32::WHITE));
    ctx.set_visuals(visuals);
    let mut fonts = FontDefinitions::default();
    const CJK_FONT_PATHS: &[&str] = &[
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "C:\\Windows\\Fonts\\msyh.ttc",
        "/System/Library/Fonts/PingFang.ttc",
    ];
    let cjk_font_bytes = CJK_FONT_PATHS.iter().find_map(|path| std::fs::read(path).ok()).or_else(|| {
        let output = std::process::Command::new("fc-match").args(["--format=%{file}", ":lang=zh-cn"]).output().ok()?;
        std::fs::read(std::str::from_utf8(&output.stdout).ok()?.trim()).ok()
    });
    if let Some(font_bytes) = cjk_font_bytes {
        fonts.font_data.insert("cjk".into(), FontData::from_owned(font_bytes).into());
        fonts.families.entry(FontFamily::Proportional).or_default().insert(0, "cjk".into());
        fonts.families.entry(FontFamily::Monospace).or_default().push("cjk".into());
    }
    egui_phosphor::add_to_fonts(&mut fonts, Variant::Regular);
    ctx.set_fonts(fonts);
}
