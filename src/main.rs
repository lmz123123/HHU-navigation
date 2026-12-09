// 程序入口：持有纯领域核心 NavigationState 与两个只读投影区域（Sidebar、MapView），单向收集并执行 NavAction。

mod domain;
mod ui;

use domain::navigation::NavigationState;
use eframe::egui;
use ui::map_view::MapView;
use ui::sidebar::Sidebar;
use ui::theme::configure_theme_and_fonts;

struct NavApp {
    nav: NavigationState,
    sidebar: Sidebar,
    map_view: MapView,
}

impl eframe::App for NavApp {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        let sidebar_out = self.sidebar.show(ctx, &self.nav);
        if let Some(action) = sidebar_out.nav_action {
            self.nav.apply(action);
        }
        let map_out = self.map_view.show(ctx, &self.nav, sidebar_out.viewport_action);
        if map_out.clicked_map {
            self.sidebar.close_picker();
        }
        if let Some(action) = map_out.nav_action {
            self.nav.apply(action);
        }
    }
}

fn main() -> eframe::Result<()> {
    let native_options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1440.0, 860.0])
            .with_min_inner_size([640.0, 480.0])
            .with_title("河海大学常州校区校园导航"),
        ..Default::default()
    };
    eframe::run_native("河海大学常州校区校园导航", native_options, Box::new(|creation_ctx| {
        configure_theme_and_fonts(&creation_ctx.egui_ctx);
        Ok(Box::new(NavApp {
            nav: NavigationState::new(),
            sidebar: Sidebar::default(),
            map_view: MapView::new(&creation_ctx.egui_ctx),
        }))
    }))
}
