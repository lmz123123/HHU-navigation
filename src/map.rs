// 校园地图数据与几何查询：内嵌底图和 campus.json，负责多入口规划、路线折线与点击命中。

use crate::ffi::{PlanParams, PlannedRoute, RoadEdge, plan_route};
use geo::{Contains, Distance, Euclidean, LineString, Point, Polygon, TriangulateEarcut};
use itertools::{Either, Itertools};
use serde::Deserialize;

pub const CAMPUS_SATELLITE_IMAGE: &[u8] = include_bytes!("../assets/campus-satellite.jpg");
const CAMPUS_MAP_JSON: &[u8] = include_bytes!("../assets/campus.json");

#[derive(Deserialize)]
pub struct Place {
    pub name: String,
    pub short_name: String,
    #[serde(default)] pub stop_minutes: u32,
    #[serde(default)] pub junction: bool,
    #[serde(default)] pub is_primary: bool,
    #[serde(default)] is_library: bool,
    pub anchor: [f32; 2],
    #[serde(default)] pub entrances: Vec<u32>,
    #[serde(default, deserialize_with = "deserialize_polygons")] pub polys: Vec<Polygon<f32>>,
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
    #[serde(skip, default = "empty_linestring")] polyline_geom: LineString<f32>,
}

const WALK_SPEED_CM_S: u32 = 125;
const BIKE_SPEED_CM_S: u32 = 420;

impl Road {
    // 步行 1.25 m/s、骑行 4.20 m/s，向上取整后再叠加路段固定延时。
    pub fn travel_time(&self, is_bike: bool) -> u32 {
        self.distance_cm.div_ceil(if is_bike { BIKE_SPEED_CM_S } else { WALK_SPEED_CM_S }) + self.delay
    }
}

fn empty_linestring() -> LineString<f32> { LineString::new(Vec::new()) }

#[derive(Deserialize)]
struct MapFile {
    node_count: u32,
    places: Vec<Place>,
    roads: Vec<Road>,
}

pub struct CampusMap {
    pub places: Vec<Place>,
    pub poi_ids: Vec<u32>,
    pub roads: Vec<Road>,
    node_count: u32,
    edges: Vec<RoadEdge>,
}

impl Default for CampusMap {
    fn default() -> Self {
        let mut map_file: MapFile = serde_json::from_slice(CAMPUS_MAP_JSON).expect("campus.json 解析失败");
        for road in &mut map_file.roads {
            road.polyline_geom = LineString::from(road.points.clone());
        }
        assert!(map_file.roads.iter().all(|road| road.from < map_file.node_count && road.to < map_file.node_count && road.distance_cm > 0));
        // 每条无向道路拆成正反两条有向边，方便后续按方向单独封路。
        let edges = map_file.roads.iter().enumerate().flat_map(|(road_index, road)| {
            let from_is_library = map_file.places[road.from as usize].is_library;
            let to_is_library = map_file.places[road.to as usize].is_library;
            let make_edge = |from, to, from_library, to_library| RoadEdge {
                from, to, road: road_index as u32, distance: road.distance_cm,
                is_main: road.is_main, has_stairs: road.has_stairs, from_library, to_library,
            };
            [make_edge(road.from, road.to, from_is_library, to_is_library), make_edge(road.to, road.from, to_is_library, from_is_library)]
        }).collect();
        let poi_ids = map_file.places.iter().enumerate().filter(|(_, place)| !place.junction).map(|(index, _)| index as u32).collect();
        Self { places: map_file.places, poi_ids, roads: map_file.roads, node_count: map_file.node_count, edges }
    }
}

impl CampusMap {
    pub fn place_name(&self, place_id: u32) -> &str { &self.places[place_id as usize].name }
    pub fn place_short_name(&self, place_id: u32) -> &str { &self.places[place_id as usize].short_name }

    pub fn road_label(&self, road_index: usize) -> String {
        let road = &self.roads[road_index];
        format!("{} ↔ {}", self.place_name(road.from), self.place_name(road.to))
    }

    pub fn road_spec(&self, road_index: usize, show_bike_hint: bool) -> &'static str {
        let road = &self.roads[road_index];
        match (road.is_main, road.has_stairs, show_bike_hint) {
            (true, true, _) => "主路 · 含台阶",
            (true, false, true) => "主路 · 可骑行",
            (true, false, false) => "主路",
            (false, true, _) => "小路 · 含台阶",
            (false, false, true) => "小路 · 仅步行",
            (false, false, false) => "小路",
        }
    }

    // 图书馆、体育场等场地有多个入口，把各站入口做笛卡尔积逐一寻路，挑总代价最小的组合。
    pub fn plan(&self, params: &PlanParams, waypoints: &[u32], closed_edges: &[(u32, u32)]) -> Option<PlannedRoute> {
        let start_place = &self.places[params.start as usize];
        let end_place = &self.places[params.end as usize];
        let waypoint_places: Vec<&Place> = waypoints.iter().map(|&place_id| &self.places[place_id as usize]).collect();
        if params.start == params.end && waypoint_places.is_empty() {
            return Some(PlannedRoute::default());
        }
        let open_edges_buf;
        let passable_edges: &[RoadEdge] = if closed_edges.is_empty() {
            &self.edges
        } else {
            open_edges_buf = self.edges.iter().copied().filter(|edge| !closed_edges.contains(&(edge.from, edge.to))).collect::<Vec<_>>();
            &open_edges_buf
        };
        let total_stop_minutes: u32 = waypoint_places.iter().map(|place| place.stop_minutes).sum();
        std::iter::once(start_place.entrances.as_slice())
            .chain(waypoint_places.iter().map(|place| place.entrances.as_slice()))
            .chain(std::iter::once(end_place.entrances.as_slice()))
            .map(|entrances| entrances.iter().copied())
            .multi_cartesian_product()
            .filter_map(|entrance_combo| {
                let start_node = entrance_combo[0];
                let end_node = *entrance_combo.last().unwrap();
                let waypoint_nodes = &entrance_combo[1..entrance_combo.len() - 1];
                let mut candidate_route = plan_route(self.node_count, passable_edges, &PlanParams { start: start_node, end: end_node, ..*params }, waypoint_nodes)?;
                candidate_route.total_distance = candidate_route.segments.iter().map(|segment| self.roads[segment.road as usize].distance_cm).sum();
                candidate_route.travel_time = candidate_route.segments.iter().map(|segment| self.roads[segment.road as usize].travel_time(params.is_bike)).sum();
                candidate_route.waypoint_stop_time = total_stop_minutes;
                // 把 C++ 返回的入口节点编号映射回原始地点编号，方便界面展示多入口场地名。
                for node_id in &mut candidate_route.ordered_waypoints {
                    let waypoint_pos = waypoint_nodes.iter().position(|&entrance| entrance == *node_id).unwrap();
                    *node_id = waypoints[waypoint_pos];
                }
                Some(candidate_route)
            })
            .min_by_key(|route| (route.routing_cost(), route.total_distance, route.travel_time))
    }

    // 按每段实际行进方向拼接道路折线，相邻段衔接处去重。
    pub fn route_polyline(&self, route: &PlannedRoute) -> Vec<[f32; 2]> {
        route.segments.iter().flat_map(|segment| {
            let road = &self.roads[segment.road as usize];
            if segment.from == road.from { Either::Left(road.points.iter().copied()) } else { Either::Right(road.points.iter().rev().copied()) }
        }).dedup().collect()
    }

    // 先判点击是否落在地点锚点附近，未命中再回退到建筑多边形内部判定。
    pub fn hit_poi(&self, map_point: [f32; 2], anchor_radius: f32) -> Option<u32> {
        let query_point = Point::new(map_point[0], map_point[1]);
        self.poi_ids.iter().copied()
            .filter_map(|place_id| {
                let anchor = self.places[place_id as usize].anchor;
                let dist_sq = (anchor[0] - map_point[0]).powi(2) + (anchor[1] - map_point[1]).powi(2);
                (dist_sq <= anchor_radius * anchor_radius).then_some((dist_sq, place_id))
            })
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, place_id)| place_id)
            .or_else(|| self.poi_ids.iter().copied().find(|&place_id| self.places[place_id as usize].polys.iter().any(|polygon| polygon.contains(&query_point))))
    }

    // 按点到折线的欧氏距离找阈值内最近的一条道路。
    pub fn hit_road(&self, map_point: [f32; 2], max_distance: f32) -> Option<usize> {
        let query_point = Point::new(map_point[0], map_point[1]);
        self.roads.iter().enumerate()
            .filter_map(|(road_index, road)| {
                let distance = Euclidean.distance(&query_point, &road.polyline_geom);
                (distance <= max_distance).then_some((distance, road_index))
            })
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, road_index)| road_index)
    }
}

pub fn triangulate_polygon(polygon: &Polygon<f32>) -> (Vec<[f32; 2]>, Vec<u32>) {
    let triangulation = polygon.earcut_triangulation();
    (triangulation.vertices, triangulation.triangle_indices.into_iter().map(|index| index as u32).collect())
}

fn deserialize_polygons<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Vec<Polygon<f32>>, D::Error> {
    let rings: Vec<Vec<[f32; 2]>> = Deserialize::deserialize(deserializer)?;
    Ok(rings.into_iter().map(|ring| Polygon::new(LineString::from(ring), vec![])).collect())
}

pub fn format_distance(centimeters: u32) -> String {
    let meters = centimeters as f32 / 100.0;
    if meters >= 1000.0 { format!("{:.2} km", meters / 1000.0) } else { format!("{meters:.0} m") }
}

pub fn format_duration(seconds: u32) -> String {
    match (seconds / 60, seconds % 60) {
        (0, secs) => format!("{secs} 秒"),
        (mins, 0) => format!("{mins} 分钟"),
        (mins, secs) => format!("{mins} 分 {secs} 秒"),
    }
}
