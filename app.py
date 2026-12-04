"""河海大学校园导航的网页界面。每次打开页面均有独立的道路设置。"""

import argparse
import math

from nicegui import ui

from campus_map import CampusMap
from navigation import catalog, plan


STYLE = """
body {background:#f3f5f0; color:#1e302d; font-family:Inter,'Microsoft YaHei',sans-serif}
.nicegui-content {display:block; padding:0}
.nav-header {background:#184b40; color:white}
.header-inner,.nav-main {width:min(1440px,100%); margin:auto; padding:24px clamp(14px,3vw,42px)}
.header-inner {display:flex; align-items:center; gap:14px}
.header-inner .heading-1 {font-size:clamp(23px,3vw,32px); font-weight:650; margin:0; line-height:1.3}
.header-inner .subtitle {font-size:13px; color:#d2e5d9; margin-top:4px}
.header-icon {font-size:32px; padding:10px; background:#285b50; border-radius:14px}
.nav-main {display:grid; grid-template-columns:minmax(0,1.6fr) minmax(320px,.93fr);
           gap:18px; align-items:start}
.pane {background:white; border:1px solid #dce3d9; border-radius:18px; padding:clamp(16px,2vw,25px);
       min-width:0; display:flex; flex-direction:column; gap:16px}
.pane .heading-2 {margin:0; font-size:21px; line-height:1.4; font-weight:650}
.pane .heading-3 {margin:0; font-size:16px; line-height:1.5; font-weight:650}
.settings-pane {grid-column:1 / -1}
.settings-grid,.endpoint-grid,.metrics {display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px}
.settings-grid {gap:24px}
.section-head {display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap}
.setting-block {display:flex; flex-direction:column; align-items:stretch; gap:10px; min-width:0}
.quiet {color:#546a62; font-size:13px}
.switch-row {display:flex; flex-wrap:wrap; align-items:center; gap:8px 14px}
.switch-row .field-label {font-weight:600; font-size:14px}
.nav-toggle {border:1px solid #dce4dd; border-radius:10px; max-width:100%; overflow:hidden}
.nav-toggle .q-btn {font-size:13px; min-height:34px; padding:3px 12px}
.map-ends {display:flex; flex-wrap:wrap; gap:6px 18px; color:#30594d; font-weight:600}
.action {min-height:40px; border-radius:10px}
.metric {background:#f2f6f1; border-radius:10px; padding:11px 13px}
.metric-value {font-size:18px; font-weight:650; color:#184b40}
.route-rows {list-style:none; margin:0; padding:0; max-height:320px; overflow-y:auto}
.route-rows li {display:flex; align-items:flex-start; gap:9px; padding:8px 0; border-bottom:1px solid #e4e9e1}
.route-rows li:last-child {border:0}
.stop-num {background:#e9f1eb; color:#235945; border-radius:6px; min-width:24px; text-align:center; font-size:13px}
.road-actions {display:flex; gap:8px; flex-wrap:wrap; align-items:center}
.road-feedback:empty {display:none}
@media(max-width:920px){.nav-main{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){.settings-grid{grid-template-columns:minmax(0,1fr)}.nav-main{gap:12px}.header-inner{padding-top:16px;padding-bottom:16px}}
"""

FIELD = "outlined dense options-dense"
QUERY_PROMPT = "选择起点和终点后可查询路线。"


def duration(seconds):
    hours, remainder = divmod(seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    parts = [f"{n} {unit}" for n, unit in ((hours, "小时"), (minutes, "分"), (seconds, "秒")) if n]
    return " ".join(parts) or "0 秒"


def grade_text(grade):
    if grade == 0:
        return "平路"
    return f"{'上坡' if grade > 0 else '下坡'} {abs(grade):g}%"


def heading(text, level=2):
    return ui.label(text).props(f"role=heading aria-level={level}").classes(f"heading-{level}")


def option_row(label, choices, initial, on_change=None):
    with ui.element("div").classes("switch-row"):
        ui.label(label).classes("field-label")
        return ui.toggle(choices, value=initial, on_change=on_change).props(
            f'unelevated no-caps toggle-color=primary aria-label="{label}"'
        ).classes("nav-toggle")


class NavigationPage:
    def __init__(self):
        self.data = catalog()
        self.names = {place["id"]: place["name"] for place in self.data["places"]}
        self.roads = {road["id"]: road for road in self.data["roads"]}
        self.slopes = {}
        self.closures = set()
        self.waypoints = []
        self.has_query = False
        self.route = None
        self.selected_road = self.data["roads"][0]["id"]
        self.highlight_selected_road = False

    def build(self):
        ui.colors(primary="#22644f", secondary="#586d63", negative="#a43835")
        ui.add_css(STYLE)
        with ui.element("header").classes("nav-header"), ui.element("div").classes("header-inner"):
            ui.icon("map").classes("header-icon").props("aria-hidden=true")
            with ui.element("div"):
                heading("河海大学校园导航", 1)
                ui.label("常州校区 · 步行与骑行路线规划").classes("subtitle")

        with ui.element("main").classes("nav-main"):
            with ui.element("section").classes("pane"):
                with ui.element("div").classes("section-head"):
                    heading("校园地图")
                    ui.label("道路分类、距离与坡度为演示数据").classes("quiet")
                self.pick = option_row("在地图上选择", {"start":"起点", "end":"终点", "via":"途经点"}, "start")
                self.map = CampusMap(self.data, self.select_place, self.toggle_road_highlight)
                with ui.element("div").classes("map-ends"):
                    self.map_start = ui.label()
                    self.map_end = ui.label()
            with ui.element("section").classes("pane"):
                heading("路线规划")
                with ui.element("div").classes("endpoint-grid"):
                    self.start = ui.select(self.names, label="起点", with_input=True,
                                           on_change=self.change_route).props(FIELD)
                    self.end = ui.select(self.names, label="终点", with_input=True,
                                         on_change=self.change_route).props(FIELD)
                self.travel = option_row("出行方式", {"walk":"步行", "bike":"骑行（仅大路）"},
                                         "walk", self.change_route)
                self.preference = option_row("路线偏好", {"distance":"距离最短", "time":"更省时间",
                                                          "accessible":"平缓好走"}, "distance", self.change_route)
                self.order = option_row("途经顺序", {"fixed":"按添加顺序", "auto":"自动排序"},
                                        "fixed", self.change_route)
                self.via = ui.select(self.names, label="途经点（最多 5 个）", value=[], multiple=True,
                                     with_input=True, on_change=self.change_waypoints).props(FIELD + " use-chips")
                with ui.row().classes("gap-2"):
                    self.query_button = ui.button("查询路线", icon="route", on_click=self.query).props(
                        "unelevated").classes("action grow")
                    self.reset_button = ui.button("重置", color="secondary", on_click=self.reset_query).props(
                        "outline").classes("action")
                    self.reset_button.disable()
                self.status = ui.label(QUERY_PROMPT).props('role=status aria-live=polite').classes("quiet")
                self.result = ui.column().classes("w-full gap-3")
            with ui.element("section").classes("pane settings-pane"):
                heading("道路设置")
                self.build_road_controls()
        self.update_road_fields(reset_direction=True)
        self.draw_map()

    def draw_map(self):
        start, end = self.start.value, self.end.value
        self.query_button.set_enabled(start is not None and end is not None)
        self.map_start.set_text(f"起点　{self.names.get(start, '未选择')}")
        self.map_end.set_text(f"终点　{self.names.get(end, '未选择')}")
        order = self.route["waypoints"] if self.route else self.waypoints
        self.map.update(start, end, order, self.route, self.closures, self.selected_road,
                        highlight_selected_road=self.highlight_selected_road)

    def change_route(self):
        if self.has_query:
            self.query()
        else:
            self.draw_map()

    def select_place(self, place):
        if self.pick.value == "via":
            if place in self.waypoints:
                ui.notify("这个地点已经是途经点。", type="warning")
                return
            self.via.set_value([*self.waypoints, place])
        else:
            field = self.start if self.pick.value == "start" else self.end
            field.set_value(place)

    def change_waypoints(self, event):
        new = list(event.value or [])
        if new == self.waypoints:
            return
        if len(new) > 5 or self.start.value in new or self.end.value in new:
            message = "最多可添加 5 个途经点。" if len(new) > 5 else "起点和终点不能作为途经点。"
            ui.notify(message, type="warning")
            self.via.set_value(list(self.waypoints))
            return
        self.waypoints = new
        self.change_route()

    def query(self):
        self.has_query = True
        self.reset_button.enable()
        self.result.clear()
        try:
            self.route = plan(self.start.value, self.end.value, self.waypoints, self.travel.value,
                              self.preference.value, self.order.value == "auto", self.slopes, self.closures)
        except ValueError as exc:
            self.route = None
            if self.start.value in self.waypoints or self.end.value in self.waypoints:
                self.status.set_text("起点或终点也是途经点，请移除重复的途经点或更换起终点。")
            else:
                self.status.set_text(str(exc))
        else:
            if self.route is None:
                self.status.set_text("当前条件下路线不可达，请检查出行方式、途经点和封路方向。")
            else:
                sequence = [self.start.value, *self.route["waypoints"], self.end.value]
                self.status.set_text(" → ".join(self.names[i] for i in sequence))
                self.show_result()
        self.draw_map()

    def reset_query(self):
        self.has_query = False
        self.route = None
        self.reset_button.disable()
        self.result.clear()
        self.status.set_text(QUERY_PROMPT)
        self.start.set_value(None)
        self.end.set_value(None)

    def show_result(self):
        route = self.route
        stops = route["stop_minutes"]
        travel_label = "步行时间" if self.travel.value == "walk" else "骑行时间"
        metrics = [("路线距离", f"{route['distance']} 米"), (travel_label, duration(route["seconds"])),
                   ("途经停留", f"{stops} 分钟"), ("预计总耗时", duration(route["seconds"] + 60 * stops))]
        with self.result:
            with ui.element("div").classes("metrics w-full"):
                for label, value in metrics:
                    with ui.element("div").classes("metric"):
                        ui.label(label).classes("quiet")
                        ui.label(value).classes("metric-value")
            if not route["segments"]:
                ui.label("已在目的地。").classes("quiet")
                return
            with ui.expansion(f"查看路段明细（{len(route['segments'])} 条）", icon="alt_route").classes("w-full"):
                with ui.element("ol").classes("route-rows").props('tabindex=0 aria-label="路段明细"'):
                    for position, segment in enumerate(route["segments"], 1):
                        road = self.roads[segment["road"]]
                        road_type = "大路" if road["main"] else "小路"
                        if road["stairs"]:
                            road_type += " · 有台阶"
                        with ui.element("li"):
                            ui.label(str(position)).classes("stop-num")
                            with ui.element("div"):
                                ui.label(f"{self.names[segment['from']]} → {self.names[segment['to']]}")
                                ui.label(f"{segment['distance']} 米 · {duration(segment['seconds'])} · "
                                         f"{road_type} · {grade_text(segment['grade'])}").classes("quiet")

    def build_road_controls(self):
        labels = {i: f"{self.names[r['from']]} ↔ {self.names[r['to']]}" for i, r in self.roads.items()}
        self.road_select = ui.select(labels, label="选择路段", value=self.selected_road, with_input=True,
                                     on_change=lambda e: self.select_road(e.value)).props(FIELD)
        self.road_detail = ui.label().classes("quiet")
        with ui.element("div").classes("settings-grid"):
            with ui.element("div").classes("setting-block"):
                heading("道路坡度", 3)
                self.slope = ui.number(label="正向坡度（%）", step=0.1).props("outlined dense")
                self.slope_hint = ui.label().classes("quiet")
                with ui.element("div").classes("road-actions"):
                    ui.button("应用坡度", on_click=self.apply_slope).props("unelevated")
                    ui.button("恢复默认坡度", on_click=self.reset_slope).props("flat")
            with ui.element("div").classes("setting-block"):
                heading("临时封路", 3)
                self.direction = ui.select({"both":"双向"}, label="管制方向", value="both").props(FIELD)
                with ui.element("div").classes("road-actions"):
                    ui.button("封闭所选方向", color="negative", on_click=lambda: self.set_closure(True)).props("outline")
                    ui.button("恢复所选方向", on_click=lambda: self.set_closure(False)).props("outline")
                    ui.button("恢复全部封路", on_click=self.reopen_all).props("flat")
                self.closure_label = ui.label().classes("quiet")
        self.road_feedback = ui.label().props("role=status aria-live=polite").classes("quiet road-feedback")

    def toggle_road_highlight(self, road_id):
        if self.selected_road == road_id and self.highlight_selected_road:
            self.highlight_selected_road = False
            self.draw_map()
        else:
            self.select_road(road_id)

    def select_road(self, road_id):
        if self.selected_road == road_id and self.highlight_selected_road:
            return
        self.highlight_selected_road = True
        if self.selected_road != road_id:
            self.selected_road = road_id
            self.road_select.set_value(road_id)
            self.road_feedback.set_text("")
            self.update_road_fields(reset_direction=True)
        self.draw_map()

    def update_road_fields(self, reset_direction=False):
        road = self.roads[self.selected_road]
        a, b = self.names[road["from"]], self.names[road["to"]]
        grade = self.slopes.get(self.selected_road, road["grade"])
        road_type = "大路" if road["main"] else "小路 · 禁止骑行"
        if road["stairs"]:
            road_type += " · 有台阶"
        self.road_detail.set_text(f"{road_type} · {road['distance']} 米 · 正向{grade_text(grade)}，反向{grade_text(-grade)}")
        self.slope.set_value(grade)
        self.slope_hint.set_text(f"填写方向为 {a} → {b}。正值上坡，负值下坡，范围为 −30% 至 30%。")
        if reset_direction:
            self.direction.set_options({"both":"双向", "forward":f"{a} → {b}", "reverse":f"{b} → {a}"}, value="both")
        closed = [f"{self.names[f]} → {self.names[t]}" for f, t in sorted(self.closures)]
        self.closure_label.set_text("已封闭　" + "、".join(closed) if closed else "当前没有封闭道路。")

    def road_updated(self, message):
        self.update_road_fields()
        self.change_route()
        self.road_feedback.set_text(message)

    def apply_slope(self):
        grade = self.slope.value
        if grade is None or not math.isfinite(grade) or abs(grade) > 30:
            self.road_feedback.set_text("请输入 −30 至 30 之间的坡度百分数。")
            return
        self.slopes[self.selected_road] = grade
        self.road_updated("已更新所选道路的双向坡度。")

    def reset_slope(self):
        self.slopes.pop(self.selected_road, None)
        self.road_updated("已恢复所选道路的默认坡度。")

    def set_closure(self, close):
        road = self.roads[self.selected_road]
        forward = road["from"], road["to"]
        reverse = road["to"], road["from"]
        directions = {"both":[forward, reverse], "forward":[forward], "reverse":[reverse]}
        arcs = directions[self.direction.value]
        if close:
            self.closures.update(arcs)
        else:
            self.closures.difference_update(arcs)
        self.road_updated("已封闭所选方向。" if close else "所选方向已恢复通行。")

    def reopen_all(self):
        self.closures.clear()
        self.road_updated("所有道路已恢复通行。")


@ui.page("/")
def home():
    NavigationPage().build()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="启动河海大学校园导航网页")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    ui.run(title="河海大学校园导航", host="127.0.0.1", port=args.port, reload=False,
           show=not args.no_browser, language="zh-CN")
