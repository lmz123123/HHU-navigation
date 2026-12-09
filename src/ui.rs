// 界面层入口：声明左右两个独立区域模块与共用主题/基础控件。

pub mod map_view;
pub mod sidebar;
pub mod theme;
pub mod widgets;

// 左侧栏向右侧地图发出的单帧视口动作。
#[derive(Clone, Copy)]
pub enum ViewportAction {
    Reset,
    FocusRoute,
}
