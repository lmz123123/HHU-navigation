// C++ 寻路与名称检索核心的 FFI 边界：把切片打成 C 结构体传过去，按需拷贝结果并接管释放。

use itertools::Itertools;
use std::ptr::NonNull;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct RoadEdge {
    pub from: u32,
    pub to: u32,
    pub road: u32,
    pub distance: u32,
    pub is_main: bool,
    pub has_stairs: bool,
    pub from_library: bool,
    pub to_library: bool,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct RouteSegment {
    pub from: u32,
    pub to: u32,
    pub road: u32,
}

#[derive(Clone, Copy, Default)]
pub struct RoutePrefs {
    pub is_bike: bool,
    pub prefer_smooth: bool,
    pub optimize_order: bool,
}

#[derive(Clone, Copy)]
pub struct PlanParams {
    pub start: u32,
    pub end: u32,
    pub prefs: RoutePrefs,
}

#[repr(C)]
struct PlanRequest {
    place_count: u32,
    edges: *const RoadEdge,
    edge_count: u32,
    start: u32,
    end: u32,
    is_bike: bool,
    prefer_smooth: bool,
    optimize_order: bool,
    waypoints: *const u32,
    waypoint_count: u32,
}

#[repr(C)]
struct RouteResult {
    reachable: bool,
    lib_visits: u32,
    weight: u32,
    ordered_waypoints: *mut u32,
    waypoint_count: u32,
    segments: *mut RouteSegment,
    segment_count: u32,
}

#[derive(Clone, Debug, Default)]
pub struct PlannedRoute {
    pub lib_visits: u32,
    pub weight: u32,
    pub total_distance: u32,
    pub travel_time: u32,
    pub waypoint_stop_time: u32,
    pub ordered_waypoints: Vec<u32>,
    pub segments: Vec<RouteSegment>,
}

#[repr(C)]
struct BstEntry {
    key: *const u32,
    key_len: u32,
    value: u32,
}

#[repr(C)]
struct RawBstTree {
    _private: [u8; 0],
}

struct SuffixMeta {
    item_index: usize,
    offset: usize,
    suffix_len: usize,
}

// 封装 C++ 静态平衡 BST：Rust 持有字符缓冲并负责后缀切分与排序打分，C++ 只做建树与前缀剪枝查找。
pub struct NameIndex {
    raw: Option<NonNull<RawBstTree>>,
    _text_buf: Vec<u32>,
    suffix_meta: Vec<SuffixMeta>,
    item_count: usize,
}

unsafe extern "C" {
    fn nav_plan_route(req: *const PlanRequest) -> RouteResult;
    fn nav_free_route(route: *mut RouteResult);
    fn nav_bst_create(sorted_entries: *const BstEntry, count: u32) -> *mut RawBstTree;
    fn nav_bst_prefix_search(tree: *const RawBstTree, query: *const u32, query_len: u32, out_values: *mut u32) -> u32;
    fn nav_bst_destroy(tree: *mut RawBstTree);
}

impl NameIndex {
    pub fn new<S: AsRef<str>>(names: &[S]) -> Self {
        let mut text_buf = Vec::new();
        let mut suffixes: Vec<(usize, SuffixMeta)> = Vec::new();
        for (item_index, name) in names.iter().enumerate() {
            let start = text_buf.len();
            text_buf.extend(name.as_ref().to_lowercase().chars().map(|ch| ch as u32));
            let len = text_buf.len() - start;
            for offset in 0..len {
                suffixes.push((start + offset, SuffixMeta { item_index, offset, suffix_len: len - offset }));
            }
        }
        suffixes.sort_by(|a, b| text_buf[a.0..a.0 + a.1.suffix_len].cmp(&text_buf[b.0..b.0 + b.1.suffix_len]));

        let mut suffix_meta = Vec::with_capacity(suffixes.len());
        let mut entries = Vec::with_capacity(suffixes.len());
        for (pos, meta) in suffixes {
            let value = suffix_meta.len() as u32;
            let key_len = meta.suffix_len as u32;
            suffix_meta.push(meta);
            entries.push(BstEntry {
                key: unsafe { text_buf.as_ptr().add(pos) },
                key_len,
                value,
            });
        }

        let raw = NonNull::new(unsafe { nav_bst_create(entries.as_ptr(), entries.len() as u32) });
        Self { raw, _text_buf: text_buf, suffix_meta, item_count: names.len() }
    }

    pub fn search(&self, query: &str) -> Vec<usize> {
        let query_utf32: Vec<u32> = query.trim().to_lowercase().chars().map(|ch| ch as u32).collect();
        if query_utf32.is_empty() {
            return (0..self.item_count).collect();
        }
        let Some(raw) = self.raw else {
            return Vec::new();
        };

        let mut hits = vec![0u32; self.suffix_meta.len()];
        let hit_count = unsafe {
            nav_bst_prefix_search(raw.as_ptr(), query_utf32.as_ptr(), query_utf32.len() as u32, hits.as_mut_ptr())
        } as usize;

        // 对同一名称的多次后缀命中去重，按“完全匹配 > 前缀匹配 > 中间片段（偏移靠前优先）”排序。
        let mut best: Vec<Option<(u8, usize)>> = vec![None; self.item_count];
        for &suffix_id in &hits[..hit_count] {
            let meta = &self.suffix_meta[suffix_id as usize];
            let tier = if meta.offset > 0 { 2 } else if meta.suffix_len == query_utf32.len() { 0 } else { 1 };
            let score = (tier, meta.offset);
            let slot = &mut best[meta.item_index];
            if slot.is_none_or(|prev| score < prev) {
                *slot = Some(score);
            }
        }
        best.into_iter()
            .enumerate()
            .filter_map(|(id, score)| score.map(|s| (s, id)))
            .sorted_unstable()
            .map(|(_, id)| id)
            .collect()
    }
}

impl Drop for NameIndex {
    fn drop(&mut self) {
        if let Some(raw) = self.raw {
            unsafe { nav_bst_destroy(raw.as_ptr()) };
        }
    }
}

pub const MAX_WAYPOINTS: usize = 5;

impl PlannedRoute {
    pub fn routing_cost(&self) -> (u32, u32) {
        (self.lib_visits, self.weight)
    }

    pub fn total_seconds(&self) -> u32 {
        self.travel_time + self.waypoint_stop_time * 60
    }
}

// 调一次 C++ 寻路并接管内存生命周期，保证无论可达与否都会调用 nav_free_route。
pub fn plan_route(
    place_count: u32,
    edges: &[RoadEdge],
    params: &PlanParams,
    waypoints: &[u32],
) -> Option<PlannedRoute> {
    let request = PlanRequest {
        place_count,
        edges: edges.as_ptr(),
        edge_count: edges.len() as u32,
        start: params.start,
        end: params.end,
        is_bike: params.prefs.is_bike,
        prefer_smooth: params.prefs.prefer_smooth,
        optimize_order: params.prefs.optimize_order,
        waypoints: waypoints.as_ptr(),
        waypoint_count: waypoints.len() as u32,
    };
    let mut raw_result = unsafe { nav_plan_route(&request) };
    let planned_route = raw_result.reachable.then(|| {
        // 无途经点时 C++ 返回空指针，不能直接传给 from_raw_parts。
        let ordered_waypoints = if raw_result.waypoint_count > 0 {
            unsafe { std::slice::from_raw_parts(raw_result.ordered_waypoints, raw_result.waypoint_count as usize) }.to_vec()
        } else {
            Vec::new()
        };
        let segments = unsafe { std::slice::from_raw_parts(raw_result.segments, raw_result.segment_count as usize) }.to_vec();
        PlannedRoute {
            lib_visits: raw_result.lib_visits,
            weight: raw_result.weight,
            ordered_waypoints,
            segments,
            ..Default::default()
        }
    });
    unsafe { nav_free_route(&mut raw_result) };
    planned_route
}
