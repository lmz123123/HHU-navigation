// 左侧常驻侧栏区域：自持下拉选择器与搜索词状态，包含顶部栏、路线规划、结果卡片与道路管制。

mod closure;
mod planner;
mod route_card;

use crate::domain::navigation::{NavAction, NavigationState};
use crate::ui::ViewportAction;
use crate::ui::theme::TEAL;
use crate::ui::widgets::toggle_button;
use eframe::egui::{self, Color32, Frame, Margin, RichText, Stroke};

const SIDEBAR_WIDTH: f32 = 356.0;

#[derive(Default, Clone, Copy)]
pub struct SidebarOutput {
    pub nav_action: Option<NavAction>,
    pub viewport_action: Option<ViewportAction>,
}

impl SidebarOutput {
    fn merge(self, other: Self) -> Self {
        Self {
            nav_action: self.nav_action.or(other.nav_action),
            viewport_action: self.viewport_action.or(other.viewport_action),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Picker {
    Start,
    End,
    Waypoint(u32),
    AddWaypoint,
    Road,
}

// 左侧栏私有交互状态：当前展开的下拉框及搜索词。
#[derive(Default)]
struct PickerState {
    active_picker: Option<Picker>,
    search_query: String,
}

impl PickerState {
    fn is_open(&self, picker: Picker) -> bool {
        self.active_picker == Some(picker)
    }

    fn toggle(&mut self, picker: Picker) {
        self.active_picker = (self.active_picker != Some(picker)).then_some(picker);
        self.search_query.clear();
    }

    fn close(&mut self) {
        self.active_picker = None;
        self.search_query.clear();
    }
}

#[derive(Default)]
pub struct Sidebar {
    picker: PickerState,
}

impl Sidebar {
    pub fn close_picker(&mut self) {
        self.picker.close();
    }

    pub fn show(&mut self, ctx: &egui::Context, nav: &NavigationState) -> SidebarOutput {
        let mut output = SidebarOutput::default();
        let sidebar_frame = Frame::new()
            .fill(Color32::WHITE)
            .stroke(Stroke::new(1.0_f32, Color32::from_rgb(226, 232, 240)))
            .inner_margin(Margin::same(12));

        egui::SidePanel::left("sidebar")
            .exact_width(SIDEBAR_WIDTH)
            .resizable(false)
            .frame(sidebar_frame)
            .show(ctx, |ui| {
                output = output.merge(draw_header(ui, nav));
                ui.separator();
                egui::ScrollArea::vertical()
                    .id_salt("sidebar_scroll")
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        output = output.merge(planner::show(ui, nav, &mut self.picker));
                        ui.add_space(10.0);
                        ui.separator();
                        ui.add_space(6.0);
                        output.nav_action = output.nav_action.or(closure::show(ui, nav, &mut self.picker));
                    });
            });
        output
    }
}

// 左栏顶部：校区标题与地名 / 路网 / 全图快捷按钮。
fn draw_header(ui: &mut egui::Ui, nav: &NavigationState) -> SidebarOutput {
    let mut output = SidebarOutput::default();
    ui.horizontal(|ui| {
        ui.label(RichText::new("河海大学常州校区").strong().size(15.0).color(TEAL));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if ui.add(toggle_button("全图", false, TEAL)).clicked() { output.viewport_action = Some(ViewportAction::Reset); }
            if ui.add(toggle_button("路网", nav.show_roads, TEAL)).clicked() { output.nav_action = Some(NavAction::ToggleRoads); }
            if ui.add(toggle_button("地名", nav.show_labels, TEAL)).clicked() { output.nav_action = Some(NavAction::ToggleLabels); }
        });
    });
    output
}
