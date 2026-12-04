"""Python 对 C17 校园导航动态库的绑定。地点、道路编号从 0 开始。"""

import ctypes as ct
from functools import lru_cache
from pathlib import Path
import sys


class _Place(ct.Structure):
    _fields_ = [
        ("name", ct.c_char_p), ("group", ct.c_char_p), ("stop_minutes", ct.c_int),
    ]


class _Road(ct.Structure):
    _fields_ = [
        ("source", ct.c_int), ("target", ct.c_int), ("distance", ct.c_int), ("main", ct.c_int),
        ("_reserved", ct.c_double), ("delay", ct.c_int), ("stairs", ct.c_int),
    ]


class _Closure(ct.Structure):
    _fields_ = [("source", ct.c_int), ("target", ct.c_int)]


class _Segment(ct.Structure):
    _fields_ = [
        ("source", ct.c_int), ("target", ct.c_int), ("road", ct.c_int),
        ("distance", ct.c_int), ("seconds", ct.c_int), ("_reserved", ct.c_double),
    ]


class _Totals(ct.Structure):
    _fields_ = [("distance", ct.c_int), ("seconds", ct.c_int), ("stop_minutes", ct.c_int)]


@lru_cache(maxsize=1)
def _library():
    if sys.platform == "win32":
        filename = "navigation.dll"
    elif sys.platform == "darwin":
        filename = "libnavigation.dylib"
    else:
        filename = "libnavigation.so"
    path = Path(__file__).resolve().parent / "native" / filename
    try:
        lib = ct.CDLL(str(path))
    except OSError as exc:
        raise RuntimeError(f"无法加载导航算法库 {path}。请先运行 python build_native.py 编译 C 动态库。") from exc

    int_ptr = ct.POINTER(ct.c_int)
    lib.nav_places.argtypes = [int_ptr]
    lib.nav_places.restype = ct.POINTER(_Place)
    try:
        lib.nav_build_name_index.argtypes = [int_ptr, ct.c_int]
    except AttributeError as exc:
        raise RuntimeError("请在 C 语言版目录中运行 python build_native.py，编译当前版本的动态库。") from exc
    lib.nav_build_name_index.restype = ct.c_int
    lib.nav_find_place.argtypes = [ct.c_char_p, int_ptr, ct.c_int]
    lib.nav_find_place.restype = ct.c_int
    lib.nav_roads.argtypes = [int_ptr]
    lib.nav_roads.restype = ct.POINTER(_Road)
    lib.nav_plan.argtypes = [
        ct.c_int, ct.c_int, int_ptr, ct.c_int, ct.c_int, ct.c_int, ct.c_int,
        ct.c_void_p, ct.c_int, ct.POINTER(_Closure), ct.c_int,
        ct.POINTER(_Segment), ct.c_int, ct.POINTER(_Totals),
    ]
    lib.nav_plan.restype = ct.c_int

    count = ct.c_int()
    lib.nav_places(ct.byref(count))
    name_index = (ct.c_int * (2 * count.value + 1))()
    if lib.nav_build_name_index(name_index, len(name_index)) != 0:
        raise RuntimeError("无法建立地点名称索引。")
    lib._name_index = name_index
    return lib


def catalog():
    """读取 C 路线库内置的地点和道路。"""
    lib = _library()
    count = ct.c_int()
    place_table = lib.nav_places(ct.byref(count))
    places = [
        {"id": i, "name": p.name.decode("utf-8"), "group": p.group.decode("utf-8"),
         "stop_minutes": p.stop_minutes}
        for i, p in enumerate(place_table[:count.value])
    ]
    road_table = lib.nav_roads(ct.byref(count))
    roads = [
        {"id": i, "from": r.source, "to": r.target, "distance": r.distance, "main": bool(r.main),
         "stairs": bool(r.stairs)}
        for i, r in enumerate(road_table[:count.value])
    ]
    return {"places": places, "roads": roads}


def find_place(name: str) -> int | None:
    """按完整名称查找地点编号，忽略首尾空白。"""
    name = name.strip()
    if not name or "\0" in name:
        return None
    lib = _library()
    index = lib._name_index
    place_id = lib.nav_find_place(name.encode("utf-8"), index, len(index))
    return place_id if place_id >= 0 else None


def plan(start, end, waypoints=(), mode="walk", preference="distance", auto=False, closures=()):
    """查询路线。seconds 仅为行进秒数，stop_minutes 为指定途经点的停留分钟数。

    closures 是 (起点编号, 终点编号) 的集合。
    返回 None 表示不可达。输入错误引发 ValueError。
    """
    lib = _library()
    place_count = ct.c_int()
    lib.nav_places(ct.byref(place_count))
    modes = {"walk": 0, "bike": 1}
    prefs = {"distance": 0, "accessible": 2}
    if mode not in modes or preference not in prefs:
        raise ValueError("未知的出行方式或路线偏好")
    waypoints = list(waypoints)
    if len(waypoints) > 5:
        raise ValueError("最多可设置五个途经点")
    stop_array = (ct.c_int * len(waypoints))(*waypoints)
    closed_values = [_Closure(source, target) for source, target in closures]
    closed_array = (_Closure * len(closed_values))(*closed_values)
    capacity = (len(waypoints) + 1) * (place_count.value - 1)
    segment_array = (_Segment * capacity)()
    totals = _Totals()
    count = lib.nav_plan(
        start, end, stop_array, len(stop_array), modes[mode], prefs[preference], int(auto),
        None, 0, closed_array, len(closed_array),
        segment_array, capacity, ct.byref(totals),
    )
    if count == -1:
        return None
    if count < 0:
        raise ValueError("请检查地点、途经点和封路方向")
    segments = [
        {"from": s.source, "to": s.target, "road": s.road, "distance": s.distance,
         "seconds": s.seconds}
        for s in segment_array[:count]
    ]
    return {
        "distance": totals.distance, "seconds": totals.seconds, "stop_minutes": totals.stop_minutes,
        "waypoints": list(stop_array), "path": [start] + [s["to"] for s in segments],
        "segments": segments,
    }
