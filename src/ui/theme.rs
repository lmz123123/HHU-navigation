// 界面配色板与主题/中文字体/Phosphor 图标初始化。

use eframe::egui::{self, Color32, FontData, FontDefinitions, FontFamily, Stroke};
use egui_phosphor::Variant;

pub const TEAL: Color32 = Color32::from_rgb(15, 118, 110);
pub const GREEN: Color32 = Color32::from_rgb(5, 150, 105);
pub const RED: Color32 = Color32::from_rgb(220, 38, 38);
pub const AMBER: Color32 = Color32::from_rgb(217, 119, 6);
pub const SLATE_900: Color32 = Color32::from_rgb(15, 23, 42);
pub const SLATE_600: Color32 = Color32::from_rgb(71, 85, 105);
pub const SLATE_500: Color32 = Color32::from_rgb(100, 116, 139);
pub const SLATE_400: Color32 = Color32::from_rgb(148, 163, 184);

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
