// 右下角缩放控件子区域：放大与缩小按钮。

use super::viewport::MapViewport;
use crate::ui::theme::SLATE_900;
use crate::ui::widgets::{card_frame, draw_centered_glyph};
use eframe::egui::{self, Align2, Color32, Margin, Order, Pos2, Stroke, Vec2};
use egui_phosphor::regular;

pub fn show(ctx: &egui::Context, viewport: &mut MapViewport) {
    egui::Area::new("zoom_controls".into()).order(Order::Middle).anchor(Align2::RIGHT_BOTTOM, Vec2::new(-14.0, -14.0)).show(ctx, |ui| {
        card_frame(10, Margin::same(3)).show(ui, |ui| {
            ui.set_width(30.0);
            ui.spacing_mut().item_spacing.y = 0.0;
            for (icon, zoom_factor, has_divider) in [(regular::PLUS, 1.22, true), (regular::MINUS, 1.0 / 1.22, false)] {
                let (button_rect, response) = ui.allocate_exact_size(Vec2::splat(30.0), egui::Sense::click());
                if response.hovered() {
                    ui.painter().rect_filled(button_rect, 6.0, Color32::from_rgb(241, 245, 249));
                }
                draw_centered_glyph(ui.painter(), button_rect.center(), icon, 15.0, SLATE_900);
                if response.clicked() { viewport.zoom_by(zoom_factor); }
                if has_divider {
                    let (divider_rect, _) = ui.allocate_exact_size(Vec2::new(30.0, 1.0), egui::Sense::hover());
                    ui.painter().line_segment(
                        [Pos2::new(divider_rect.left() + 4.0, divider_rect.center().y), Pos2::new(divider_rect.right() - 4.0, divider_rect.center().y)],
                        Stroke::new(1.0_f32, Color32::from_rgb(226, 232, 240)),
                    );
                }
            }
        });
    });
}
