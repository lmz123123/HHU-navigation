use crate::ffi::{PlanParams, PlannedRoute, RoadEdge, plan_route};
use geo::{Contains, Distance, Euclidean, LineString, Point, Polygon, TriangulateEarcut};
use itertools::Itertools;
use serde::Deserialize;
use svgtypes::{PathParser, PathSegment};

pub const MAP_IMAGE: &[u8] = include_bytes!("../assets/campus-satellite.jpg");
const MAP_JSON: &[u8] = include_bytes!("../assets/campus.json");
const PRIMARY: &[&str] = &[
    "北门（3号门）", "西门（4号门）", "东门（2号门）", "南门（1号门）", "图书馆", "公共教学楼（A/B/F区）",
    "公共教学楼（C/D/E区）", "行政楼", "南体育场（10号）", "北体育场（43号）", "游泳馆", "体育馆", "一食堂", "二食堂", "三食堂",
    "国际学术交流中心",
];

#[derive(Deserialize)]
pub struct Place {
    pub name: String,
    #[serde(default)] pub stop_minutes: u32,
    #[serde(default)] pub junction: bool,
    #[serde(default)] is_library: bool,
    #[serde(default)] shape: String,
    pub anchor: [f32; 2],
    #[serde(default)] pub entrances: Vec<u32>,
    #[serde(skip)] pub short_name: String,
    #[serde(skip)] pub is_primary: bool,
    #[serde(skip)] pub polys: Vec<Polygon<f32>>,
}

#[derive(Deserialize)]
pub struct Road {
    pub from: u32,
    pub to: u32,
    pub distance_cm: u32,
    #[serde(rename = "main")] pub is_main: bool,
    #[serde(default, rename = "stairs")] pub has_stairs: bool,
    #[serde(default)] delay: u32,
    pub points: Vec<[f32; 2]>,
    #[serde(skip, default = "empty_line")] line: LineString<f32>,
}

const WALK_SPEED_CM_S: u32 = 125;
const BIKE_SPEED_CM_S: u32 = 420;

impl Road {
    pub fn travel_time(&self, is_bike: bool) -> u32 {
        self.distance_cm.div_ceil(if is_bike { BIKE_SPEED_CM_S } else { WALK_SPEED_CM_S }) + self.delay
    }
}

fn empty_line() -> LineString<f32> { LineString::new(Vec::new()) }

#[derive(Deserialize)]
struct MapFile { places: Vec<Place>, #[serde(default)] areas: Vec<Place>, roads: Vec<Road> }

pub struct CampusMap { pub places: Vec<Place>, pub poi_ids: Vec<u32>, pub roads: Vec<Road>, node_count: u32, edges: Vec<RoadEdge> }

impl Default for CampusMap {
    fn default() -> Self {
        let mut raw: MapFile = serde_json::from_slice(MAP_JSON).expect("campus.json 解析失败");
        let n = raw.places.len() as u32;
        let mut libs = vec![false; raw.places.len()];
        let places: Vec<Place> = raw.places.drain(..).chain(raw.areas.drain(..)).enumerate().map(|(i, mut p)| {
            p.is_primary = PRIMARY.contains(&p.name.as_str());
            p.short_name = short_label(&p.name);
            p.polys = parse_svg_polygons(&p.shape);
            if p.entrances.is_empty() { p.entrances.push(i as u32); }
            else if p.is_library { p.entrances.iter().for_each(|&e| libs[e as usize] = true); }
            p
        }).collect();
        for r in &mut raw.roads { r.line = LineString::from(r.points.clone()); }
        assert!(raw.roads.iter().all(|r| r.from < n && r.to < n && r.distance_cm > 0));
        let edges: Vec<RoadEdge> = raw.roads.iter().enumerate().flat_map(|(id, r)| {
            let (fl, tl) = (libs[r.from as usize], libs[r.to as usize]);
            let mk = |from, to, from_library, to_library| RoadEdge {
                from, to, road: id as u32, distance: r.distance_cm,
                is_main: r.is_main, has_stairs: r.has_stairs, from_library, to_library,
            };
            [mk(r.from, r.to, fl, tl), mk(r.to, r.from, tl, fl)]
        }).collect();
        let poi_ids = places.iter().enumerate().filter(|(_, p)| !p.junction).map(|(i, _)| i as u32).collect();
        Self { places, poi_ids, roads: raw.roads, node_count: n, edges }
    }
}

impl CampusMap {
    pub fn name(&self, id: u32) -> &str { &self.places[id as usize].name }
    pub fn short(&self, id: u32) -> &str { &self.places[id as usize].short_name }
    pub fn road_label(&self, i: usize) -> String { format!("{} ↔ {}", self.name(self.roads[i].from), self.name(self.roads[i].to)) }
    pub fn road_spec(&self, i: usize, bike: bool) -> &'static str {
        let r = &self.roads[i];
        match (r.is_main, r.has_stairs, bike) {
            (true, true, _) => "主路 · 含台阶", (true, false, true) => "主路 · 可骑行", (true, false, false) => "主路",
            (false, true, _) => "小路 · 含台阶", (false, false, true) => "小路 · 仅步行", (false, false, false) => "小路",
        }
    }

    pub fn plan(&self, params: &PlanParams, waypoints: &[u32], closures: &[(u32, u32)]) -> Option<PlannedRoute> {
        let (sp, ep) = (&self.places[params.start as usize], &self.places[params.end as usize]);
        let wps: Vec<&Place> = waypoints.iter().map(|&w| &self.places[w as usize]).collect();
        if params.start == params.end && wps.is_empty() { return Some(PlannedRoute::default()); }
        let open_buf;
        let edges: &[RoadEdge] = if closures.is_empty() {
            &self.edges
        } else {
            open_buf = self.edges.iter().copied().filter(|e| !closures.contains(&(e.from, e.to))).collect::<Vec<_>>();
            &open_buf
        };
        let total_stop: u32 = wps.iter().map(|w| w.stop_minutes).sum();
        std::iter::once(sp.entrances.as_slice()).chain(wps.iter().map(|w| w.entrances.as_slice())).chain(std::iter::once(ep.entrances.as_slice()))
            .map(|s| s.iter().copied()).multi_cartesian_product()
            .filter_map(|p| {
                let (s, e, mid) = (p[0], *p.last().unwrap(), &p[1..p.len() - 1]);
                let mut r = plan_route(self.node_count, edges, &PlanParams { start: s, end: e, ..*params }, mid)?;
                r.total_distance = r.segments.iter().map(|seg| self.roads[seg.road as usize].distance_cm).sum();
                r.travel_time = r.segments.iter().map(|seg| self.roads[seg.road as usize].travel_time(params.is_bike)).sum();
                r.waypoint_stop_time = total_stop;
                for n in &mut r.ordered_waypoints { *n = waypoints[mid.iter().position(|&x| x == *n).unwrap()]; }
                Some(r)
            })
            .min_by_key(|r| (r.cost(), r.total_distance, r.travel_time))
    }

    pub fn route_polyline(&self, route: &PlannedRoute) -> Vec<[f32; 2]> {
        let mut pts = Vec::new();
        for seg in &route.segments {
            let r = &self.roads[seg.road as usize];
            let list: Vec<_> = if seg.from == r.from { r.points.clone() } else { r.points.iter().rev().copied().collect() };
            for p in list { if pts.last() != Some(&p) { pts.push(p); } }
        }
        pts
    }

    pub fn hit_poi(&self, pt: [f32; 2], r: f32) -> Option<u32> {
        let p = Point::new(pt[0], pt[1]);
        self.poi_ids.iter().copied()
            .filter_map(|id| { let a = self.places[id as usize].anchor; let d2 = (a[0] - pt[0]).powi(2) + (a[1] - pt[1]).powi(2); (d2 <= r * r).then_some((d2, id)) })
            .min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, id)| id)
            .or_else(|| self.poi_ids.iter().copied().find(|&id| self.places[id as usize].polys.iter().any(|g| g.contains(&p))))
    }

    pub fn hit_road(&self, pt: [f32; 2], max_d: f32) -> Option<usize> {
        let p = Point::new(pt[0], pt[1]);
        self.roads.iter().enumerate()
            .filter_map(|(i, r)| { let d = Euclidean.distance(&p, &r.line); (d <= max_d).then_some((d, i)) })
            .min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, i)| i)
    }
}

pub fn triangulate_poly(poly: &Polygon<f32>) -> (Vec<[f32; 2]>, Vec<u32>) {
    let raw = poly.earcut_triangulation();
    (raw.vertices, raw.triangle_indices.into_iter().map(|i| i as u32).collect())
}

fn parse_svg_polygons(shape: &str) -> Vec<Polygon<f32>> {
    let (mut polys, mut ring, mut cur) = (Vec::new(), Vec::new(), [0.0_f32; 2]);
    for seg in PathParser::from(shape).flatten() {
        match seg {
            PathSegment::MoveTo { x, y, .. } | PathSegment::LineTo { x, y, .. } => { cur = [x as f32, y as f32]; ring.push(cur); }
            PathSegment::HorizontalLineTo { x, .. } => { cur[0] = x as f32; ring.push(cur); }
            PathSegment::VerticalLineTo { y, .. } => { cur[1] = y as f32; ring.push(cur); }
            PathSegment::ClosePath { .. } => polys.push(Polygon::new(LineString::from(std::mem::take(&mut ring)), vec![])),
            _ => {}
        }
    }
    polys
}

fn short_label(name: &str) -> String {
    let mut s = name.replace("公共教学楼（A/B/F区）", "公教 A/B/F").replace("公共教学楼（C/D/E区）", "公教 C/D/E");
    while let (Some(l), Some(r)) = (s.find('（'), s.find('）')) { if l < r { s.replace_range(l..r + '）'.len_utf8(), ""); } else { break; } }
    s.replace("学生宿舍", "宿舍").replace("科学与工程", "").replace("与自动化", "").replace("与金融", "")
}

pub fn fmt_dist(cm: u32) -> String { let m = cm as f32 / 100.0; if m >= 1000.0 { format!("{:.2} km", m / 1000.0) } else { format!("{m:.0} m") } }
pub fn fmt_dur(sec: u32) -> String { match (sec / 60, sec % 60) { (0, s) => format!("{s} 秒"), (m, 0) => format!("{m} 分钟"), (m, s) => format!("{m} 分 {s} 秒") } }
