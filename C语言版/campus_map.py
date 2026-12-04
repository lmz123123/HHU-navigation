"""Python 绘制校园地图。SVG 几何使用底图原始像素，地点及道路编号来自 C 路线库。"""

import json
from functools import partial
from pathlib import Path

from nicegui import app, ui


ASSETS = Path(__file__).resolve().parent / 'assets'
GEOMETRY = json.loads((ASSETS / 'geometry.json').read_text(encoding='utf-8'))
ROUTE_COLOR = '#2563EB'
app.add_static_files('/navigation-map', ASSETS)

MAP_CSS = """
.campus-frame { width: 100%; aspect-ratio: 995 / 783; position: relative; overflow: hidden;
  background: #e8eddf; border: 1px solid #d6ded4; border-radius: 12px;
  touch-action: pan-y; user-select: none; }
.campus-frame.is-zoomed { cursor: grab; touch-action: none; }
.campus-frame .campus-art { position: absolute; width: 100%; height: 100%; }
.campus-art svg { display: block; width: 100%; height: 100%; }
.campus-art [role=button] { cursor: pointer; }
.campus-art .road { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.campus-art .main { stroke: #45695e; stroke-width: 2.5; opacity: .62; }
.campus-art .minor { stroke: #586965; stroke-width: 2; stroke-dasharray: 4 5; opacity: .65; }
.campus-art .hit { stroke: transparent; stroke-width: 12; }
.campus-art .outline { fill: #718d83; fill-opacity: .13; stroke: #526f64; stroke-width: 1.3; }
.campus-art .symbol { fill: #fffefa; stroke: #416259; stroke-width: 1.7; }
.campus-art .place-label { font: 700 12px Arial, sans-serif; fill: #25493e; pointer-events: none; }
.campus-art .place:hover .outline, .campus-art .place:focus .outline { fill-opacity: .55; stroke-width: 3; }
.campus-art .stop .outline { fill: var(--mark); stroke: var(--mark); fill-opacity: .45; stroke-width: 2.5; }
.campus-art .stop .symbol { fill: var(--mark); stroke: white; stroke-width: 2.4; }
.campus-art .stop .place-label { fill: white; font: bold 12px "Microsoft YaHei", sans-serif; }
.campus-map-tools { position: absolute; bottom: 10px; right: 10px; gap: 0; background: #fffefa;
  border: 1px solid #cbd4cb; border-radius: 8px; color: #244e41; overflow: hidden; }
.campus-map-tools .q-btn { min-width: 34px; min-height: 32px; padding: 2px 7px; }
"""


def path_data(points):
    return 'M' + 'L'.join(f'{x:g} {y:g}' for x, y in points)


def last_intersection(a, b, start, end):
    """返回前进线段与已有线段最后相交的位置比例，包括重合的情况。"""
    ax, ay = a[0] - start[0], a[1] - start[1]
    ux, uy = b[0] - a[0], b[1] - a[1]
    vx, vy = end[0] - start[0], end[1] - start[1]
    cross = vx * uy - vy * ux
    offset = ax * vy - ay * vx
    if abs(cross) > 1e-9:
        fraction = (ax * uy - ay * ux) / cross
        along_existing = offset / cross
        if -1e-9 <= fraction <= 1 + 1e-9 and -1e-9 <= along_existing <= 1 + 1e-9:
            return min(1, max(0, fraction))
        return None
    if abs(offset) > 1e-9:
        return None
    length_sq = vx * vx + vy * vy
    first = (ax * vx + ay * vy) / length_sq
    last = first + (ux * vx + uy * vy) / length_sq
    overlap_end = min(1, max(first, last))
    if overlap_end >= max(0, min(first, last)):
        return overlap_end
    return None


def append_route_point(points, point):
    if not points:
        points.append(point)
        return
    start = points[-1]
    if start == point:
        return

    # 经过共用路口时，从最后一个交点继续，去掉走到中间地点再折返的线条。
    fraction = 0
    cut = None
    for index, (a, b) in enumerate(zip(points, points[1:])):
        hit = last_intersection(a, b, start, point)
        if hit is not None and hit > fraction + 1e-9:
            fraction, cut = hit, index
    if cut is not None:
        del points[cut + 1:]
        join = tuple(s + fraction * (p - s) for s, p in zip(start, point))
        if points[-1] != join:
            points.append(join)
    if points[-1] != point:
        points.append(point)


def arrow_path(points, reverse):
    """把箭头放在最长直线段，避免箭头覆盖建筑。"""
    a, b = max(zip(points, points[1:]),
               key=lambda pair: sum((p - q) ** 2 for p, q in zip(*pair)))
    if reverse:
        a, b = b, a
    return path_data([(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
                      for t in (0.40, 0.64)])


def svg_node(tag, **attributes):
    element = ui.element(tag)
    element.props.update(attributes)
    return element


def near_segment(x, y, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dy * dy
    fraction = ((x - a[0]) * dx + (y - a[1]) * dy) / length_sq if length_sq else 0
    fraction = max(0, min(1, fraction))
    # 对应透明命中线条的 12 像素宽度，折线端点使用圆角。
    return (x - a[0] - fraction * dx) ** 2 + (y - a[1] - fraction * dy) ** 2 <= 36


class CampusMap:
    def __init__(self, catalog, on_place, on_road):
        self.places = {p['id']: p for p in catalog['places']}
        self.roads = {r['id']: r for r in catalog['roads']}
        self.on_place, self.on_road = on_place, on_road
        self.selected_road = None
        self.zoom, self.left, self.top = 1.0, 0.0, 0.0
        self.width, self.height = 995, 783
        self.drag = None
        self.dragged = False
        self.changing_choice = False
        self.place_views = {}
        self.lines = {}
        for rid, road in self.roads.items():
            a, b = road['from'], road['to']
            key = f'{min(a, b)}-{max(a, b)}'
            points = GEOMETRY['roads'][key]
            # 这条折线从图书馆开始，路网表从公共教学楼开始。
            if (a, b) == (5, 4):
                points = list(reversed(points))
            self.lines[rid] = (points, path_data(points))

        ui.add_css(MAP_CSS)
        with ui.element('div').classes('w-full relative'):
            with ui.element('div').classes('campus-frame') as self.frame:
                ui.element('q-resize-observer').props('debounce=0').on(
                    'resize', self._resize, ['width', 'height'])
                with ui.element('div').classes('campus-art') as self.art:
                    self._draw_map()
            with ui.row().classes('campus-map-tools items-center'):
                self.zoom_out = ui.button('−', on_click=lambda: self._zoom(1 / 1.4))
                self.zoom_out.props('flat dense aria-label="缩小地图"')
                self.fit = ui.button('全图', on_click=lambda: self._zoom(0))
                self.fit.props('flat dense aria-label="查看全图"')
                self.zoom_in = ui.button('+', on_click=lambda: self._zoom(1.4))
                self.zoom_in.props('flat dense aria-label="放大地图"')
        self.choice = ui.select({}, label='此处重叠的路段', on_change=self._choose_road
                                ).props('outlined dense').classes('w-full')
        self.choice.set_visibility(False)
        with ui.row().classes('items-center gap-x-4 gap-y-1').style('font-size:12px;color:#50635c'):
            for label, line in [('大路', 'solid #45695e'), ('小路', 'dashed #586965'),
                                ('规划路线', f'solid {ROUTE_COLOR}'), ('封闭方向', 'dashed #b33e40')]:
                with ui.row().classes('items-center gap-1'):
                    ui.element('span').style(f'width:18px;border-top:3px {line}')
                    ui.label(label)

        self.frame.on('wheel.prevent', self._wheel, ['deltaY', 'offsetX', 'offsetY'])
        self.frame.on('pointerdown', self._begin_drag, ['pointerId', 'button', 'clientX', 'clientY'])
        motion_args = ['pointerId', 'clientX', 'clientY', 'buttons']
        self.frame.on('pointermove', self._move_drag, motion_args, throttle=0.025, trailing_events=False)
        self.frame.on('pointerup', self._end_drag, motion_args)
        self.frame.on('pointercancel', self._cancel_drag, ['pointerId'])
        self.frame.on('pointerleave', self._cancel_drag, ['pointerId'])
        self.frame.on('click', lambda: self.choice.set_visibility(False), [])
        self._view(0, 0)

    def _draw_map(self):
        with svg_node('svg', viewBox='217 141 995 783', preserveAspectRatio='none',
                      role='group', **{'aria-label': '常州校区地点与道路'}):
            with svg_node('defs'):
                with svg_node('marker', viewBox='0 0 10 10', refX=8, refY=5,
                              markerWidth=4, markerHeight=4, orient='auto') as marker:
                    svg_node('path', d='M0 0L10 5L0 10Z', fill='#b33e40')
            self.arrow_id = marker.html_id
            svg_node('image', href='/navigation-map/campus-plan.jpg', width=1474, height=959)
            for rid, road in self.roads.items():
                name = self._road_name(road)
                with svg_node('g', role='button', tabindex=0, **{'data-road': rid, 'aria-label': name}
                              ).classes('road') as group:
                    svg_node('title', textContent=f"{name} · {road['distance']} 米")
                    d = self.lines[rid][1]
                    svg_node('path', d=d).classes('hit')
                    svg_node('path', d=d).classes('line main' if road['main'] else 'line minor')
                group.on('click.stop', partial(self._pick_road, rid), ['offsetX', 'offsetY'])
                self._keyboard(group, partial(self._show_roads, [rid]))
            self.accents = svg_node('g', fill='none', **{'stroke-linejoin': 'round',
                                    'stroke-linecap': 'round', 'pointer-events': 'none'})
            for pid, place in self.places.items():
                shape = GEOMETRY['places'][pid]
                x, y = shape['anchor']
                with svg_node('g', role='button', tabindex=0, **{'data-place': pid,
                              'aria-label': place['name']}).classes('place') as group:
                    svg_node('title', textContent=place['name'])
                    svg_node('path', d=shape['shape'], **{'fill-rule': 'evenodd'}).classes('outline')
                    circle = svg_node('circle', cx=x, cy=y, r=9).classes('symbol')
                    label = svg_node('text', x=x, y=y, textContent=str(pid + 1),
                                     **{'text-anchor': 'middle', 'dominant-baseline': 'central'}
                                     ).classes('place-label')
                self.place_views[pid] = (group, circle, label)
                group.on('click.stop', partial(self._pick_place, pid, False), [])
                self._keyboard(group, partial(self._pick_place, pid, True))

    @staticmethod
    def _keyboard(group, callback):
        group.on('keydown.enter.prevent.stop', callback, [])
        group.on('keydown.space.prevent.stop', callback, [])

    def _resize(self, event):
        self.width = max(1, event.args['width'])
        self.height = max(1, event.args['height'])

    def _begin_drag(self, event):
        e = event.args
        if e['button'] != 0:
            return
        self.dragged = False
        if self.zoom > 1:
            self.drag = (e['pointerId'], e['clientX'], e['clientY'], self.left, self.top)

    def _move_drag(self, event):
        e = event.args
        if self.drag is None or self.drag[0] != e['pointerId']:
            return
        _, sx, sy, left, top = self.drag
        dx, dy = e['clientX'] - sx, e['clientY'] - sy
        if not self.dragged and dx * dx + dy * dy < 25:
            return
        self.dragged = True
        self._view(left + dx / self.width, top + dy / self.height)

    def _end_drag(self, event):
        self._move_drag(event)
        self._cancel_drag(event)

    def _cancel_drag(self, event):
        if self.drag and self.drag[0] == event.args['pointerId']:
            self.drag = None

    def _view(self, left, top):
        self.left = min(0.0, max(1 - self.zoom, left))
        self.top = min(0.0, max(1 - self.zoom, top))
        self.art.style(f'left:{100 * self.left}%;top:{100 * self.top}%;'
                       f'width:{100 * self.zoom}%;height:{100 * self.zoom}%')
        self.frame.classes(add='is-zoomed' if self.zoom > 1 else None,
                           remove='is-zoomed' if self.zoom == 1 else None)
        self.zoom_in.set_enabled(self.zoom < 4)
        self.zoom_out.set_enabled(self.zoom > 1)
        self.fit.set_enabled(self.zoom > 1)

    def _zoom(self, factor, x=0.5, y=0.5):
        old_zoom = self.zoom
        self.zoom = max(1.0, min(4.0, old_zoom * factor))
        scale = self.zoom / old_zoom
        self._view(x - (x - self.left) * scale, y - (y - self.top) * scale)

    def _wheel(self, event):
        e = event.args
        if e['deltaY']:
            self._zoom(1.2 if e['deltaY'] < 0 else 1 / 1.2,
                       self.left + e['offsetX'] / self.width,
                       self.top + e['offsetY'] / self.height)

    def _choose_road(self, event):
        if not self.changing_choice and event.value in self.roads:
            self.on_road(event.value)

    def _road_name(self, road):
        return f"{self.places[road['from']]['name']} ↔ {self.places[road['to']]['name']}"

    def _pick_place(self, pid, keyboard):
        if keyboard or not self.dragged:
            self.choice.set_visibility(False)
            self.on_place(pid)

    def _pick_road(self, rid, event):
        if self.dragged:
            return
        # SVG 鼠标偏移量以整个地图图层的左上角为原点，换算回底图原始坐标。
        x = 217 + event.args['offsetX'] * 995 / (self.width * self.zoom)
        y = 141 + event.args['offsetY'] * 783 / (self.height * self.zoom)
        hits = [rid]
        for other, (points, _) in self.lines.items():
            if other != rid and any(near_segment(x, y, a, b) for a, b in zip(points, points[1:])):
                hits.append(other)
        self._show_roads(hits)

    def _show_roads(self, road_ids):
        options = {rid: self._road_name(self.roads[rid]) for rid in road_ids}
        self.choice.set_visibility(len(options) > 1)
        selected = self.selected_road if self.selected_road in options else road_ids[0]
        self.changing_choice = True
        try:
            self.choice.set_options(options, value=selected)
        finally:
            self.changing_choice = False
        self.on_road(selected)

    def _route_path(self, route):
        parts = []
        points = []
        stops = iter(route['waypoints'])
        next_stop = next(stops, None)
        for segment in route['segments']:
            road_id = segment['road']
            line, _ = self.lines[road_id]
            if segment['from'] != self.roads[road_id]['from']:
                line = reversed(line)
            for point in line:
                append_route_point(points, tuple(point))
            if segment['to'] == next_stop:
                parts.append(path_data(points))
                points = []
                next_stop = next(stops, None)
        if points:
            parts.append(path_data(points))
        return ''.join(parts)

    def update(self, start, end, waypoints, route, closures, selected_road=None, *, highlight_selected_road=True):
        self.selected_road = selected_road
        if self.choice.visible and selected_road not in self.choice.options:
            self.choice.set_visibility(False)
        self.accents.clear()
        with self.accents:
            if highlight_selected_road and selected_road is not None:
                svg_node('path', d=self.lines[selected_road][1], stroke='#d29435', **{'stroke-width': 9})
            d = self._route_path(route) if route else ''
            if d:
                svg_node('path', d=d, stroke='white', **{'stroke-width': 7})
                svg_node('path', d=d, stroke=ROUTE_COLOR, **{'stroke-width': 4.5})
            for rid, road in self.roads.items():
                a, b = road['from'], road['to']
                forward, back = (a, b) in closures, (b, a) in closures
                if forward or back:
                    points, d = self.lines[rid]
                    svg_node('path', d=d, stroke='#b33e40', **{'stroke-width': 4, 'stroke-dasharray': '7 5'})
                    if forward != back:
                        svg_node('path', d=arrow_path(points, reverse=back), stroke='#b33e40',
                                 **{'stroke-width': 4, 'marker-end': f'url(#{self.arrow_id})'})
        stops = {v: (str(i), '#986311') for i, v in enumerate(waypoints, 1)}
        if start is not None:
            stops[start] = ('起', '#0a7056')
        if end is not None:
            stops[end] = ('终', '#a44c3e')
        for pid, (group, circle, label) in self.place_views.items():
            text, color = stops.get(pid, (str(pid + 1), ''))
            group.classes(add='stop' if color else None, remove=None if color else 'stop')
            group.style(f'--mark:{color or "transparent"}')
            circle.props['r'] = 12 if color else 9
            label.props['textContent'] = text
