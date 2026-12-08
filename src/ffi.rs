// C++ 寻路核心的 FFI 边界：把切片打成 C 结构体传过去，拿回结果后拷贝进 Vec 并立即释放。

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

#[derive(Clone, Copy)]
pub struct PlanParams {
    pub start: u32,
    pub end: u32,
    pub is_bike: bool,
    pub prefer_smooth: bool,
    pub optimize_order: bool,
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

unsafe extern "C" {
    fn nav_plan_route(req: *const PlanRequest) -> RouteResult;
    fn nav_free_route(route: *mut RouteResult);
}

pub const MAX_WAYPOINTS: usize = 5;

impl PlannedRoute {
    pub fn routing_cost(&self) -> (u32, u32) {
        (self.lib_visits, self.weight)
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
        is_bike: params.is_bike,
        prefer_smooth: params.prefer_smooth,
        optimize_order: params.optimize_order,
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
