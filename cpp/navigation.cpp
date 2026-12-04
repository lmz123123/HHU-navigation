// 校园导航的计算核心。所有地点、道路、通行规则和路线权重均由本库管理。
#include <algorithm>
#include <array>
#include <cmath>
#include <iterator>
#include <limits>

#ifdef _WIN32
#define NAV_EXPORT extern "C" __declspec(dllexport)
#else
#define NAV_EXPORT extern "C" __attribute__((visibility("default")))
#endif

// 导出接口仅使用 C 兼容类型。id 是下列静态表的下标，坡度单位为百分数。
struct Place { const char* name; const char* group; int stop_minutes; };
struct Road {
    int from, to, distance, main;
    double grade = 0;
    int delay = 0, stairs = 0;
};
struct Slope { int road; double grade; };
struct Closure { int from, to; };
struct Segment { int from, to, road, distance, seconds; double grade; };
struct Totals { int distance, seconds, stop_minutes; };

namespace {
constexpr Place places[] = {
    {"北门", "四个校门", 0}, {"西门", "四个校门", 0},
    {"东门", "四个校门", 0}, {"南门", "四个校门", 0},
    {"图书馆", "教学与学院", 0}, {"公共教学楼", "教学与学院", 0},
    {"学生服务中心", "服务与餐饮", 0}, {"行政楼", "教学与学院", 0},
    {"人工智能与自动化学院楼", "教学与学院", 0}, {"信息科学与工程学院", "教学与学院", 0},
    {"水土保持与应急管理学院", "教学与学院", 0}, {"经济与金融学院", "教学与学院", 0},
    {"未来技术学院", "教学与学院", 0}, {"明义书院与国际交流中心", "文化与运动", 0},
    {"学生宿舍一区", "宿舍区", 0}, {"一食堂", "服务与餐饮", 30},
    {"学生宿舍二区", "宿舍区", 0}, {"二食堂", "服务与餐饮", 30},
    {"学生宿舍三区", "宿舍区", 0}, {"三食堂", "服务与餐饮", 30},
    {"体育运动区", "文化与运动", 0}, {"校医院", "服务与餐饮", 0},
    {"机电学院与工程训练中心", "教学与学院", 0}, {"新能源与材料学院", "教学与学院", 0},
    {"展览馆、音乐厅与剧场", "文化与运动", 0},
};

// 从、至、米数、大路；其后可选正向坡度、固定延时（秒）、台阶。
// 底图约 64 像素对应 100 米。既有米数向折线估算值小幅修正（每段最多 15%）。
constexpr Road roads[] = {
    {0, 5, 207, 1}, {0, 11, 251, 1}, {0, 16, 321, 1, 3}, {1, 15, 184, 0, 0, 0, 1},
    {1, 14, 217, 1}, {1, 8, 368, 0, 0, 90, 1}, {2, 17, 264, 1}, {2, 18, 188, 1},
    {2, 21, 89, 1}, {3, 20, 381, 1}, {3, 22, 241, 1}, {3, 23, 483, 0},
    {5, 4, 127, 1}, {5, 11, 160, 0}, {5, 24, 218, 0}, {5, 8, 244, 1},
    {4, 6, 126, 1}, {4, 7, 178, 1}, {4, 24, 230, 0}, {6, 7, 166, 0},
    {6, 16, 253, 1}, {6, 17, 218, 1}, {6, 24, 120, 0}, {7, 9, 382, 1},
    {7, 18, 423, 1}, {7, 22, 266, 1, -3.5}, {7, 24, 149, 1}, {8, 9, 153, 1},
    {8, 12, 207, 1, 4.5}, {8, 15, 218, 1}, {9, 10, 172, 1, 5.5}, {9, 14, 220, 1},
    {10, 20, 184, 1}, {10, 22, 541, 0}, {12, 13, 172, 1}, {13, 14, 287, 1},
    {13, 15, 207, 0}, {14, 20, 143, 0}, {16, 17, 145, 1, -2.5}, {17, 18, 226, 0},
    {18, 19, 164, 1}, {18, 21, 142, 0}, {19, 23, 209, 1}, {20, 22, 598, 0},
    {22, 23, 158, 1}, {22, 24, 162, 0}, {4, 8, 252, 1}, {6, 21, 345, 0},
    {7, 3, 243, 1}, {12, 11, 192, 1}, {4, 19, 457, 1},
    {14, 15, 40, 0}, {8, 10, 55, 0}, {18, 23, 40, 0}, {19, 22, 140, 0},
    {4, 9, 303, 1}, {4, 23, 497, 1},
};

constexpr int place_count = std::size(places);
constexpr int road_count = std::size(roads);
constexpr int max_stops = 5;
constexpr int library_id = 4;
constexpr double infinity = std::numeric_limits<double>::infinity();
enum class Preference { distance, time, accessible };

struct RouteCost {
    int library_visits = 0;
    double weight = 0;
};

// 骑行优先减少经过图书馆的次数，再按用户选择的路线偏好比较。
bool operator<(const RouteCost& left, const RouteCost& right) {
    if (left.weight == infinity || right.weight == infinity) return left.weight < right.weight;
    if (left.library_visits != right.library_visits) return left.library_visits < right.library_visits;
    return left.weight < right.weight;
}

RouteCost operator+(const RouteCost& left, const RouteCost& right) {
    return {left.library_visits + right.library_visits, left.weight + right.weight};
}

struct Arc {
    Segment segment;
    int next;
    RouteCost cost;
};
struct Graph {
    std::array<int, place_count> head;
    std::array<Arc, 2 * road_count> arcs;
};

bool valid_place(int id) { return id >= 0 && id < place_count; }

// 连同通行设置在内的邻接表只属于本次查询。不同浏览器的坡度和封路互不干扰。
Graph build_graph(bool bike, Preference preference, const std::array<double, road_count>& grades,
                  const std::array<std::array<bool, place_count>, place_count>& closed) {
    Graph graph{};
    graph.head.fill(-1);
    for (int i = 0; i < road_count; ++i) {
        const Road& road = roads[i];
        for (int direction = 0; direction < 2; ++direction) {
            int from = direction == 0 ? road.from : road.to;
            int to = direction == 0 ? road.to : road.from;
            double grade = direction == 0 ? grades[i] : -grades[i];
            double slope = grade / 100;
            double speed = bike ? 4.20 * std::clamp(1 - 7 * slope, 0.25, 1.40)
                                : 1.25 * std::clamp(1 - 3 * slope, 0.55, 1.30);
            int seconds = static_cast<int>(std::ceil(road.distance / speed)) + road.delay;
            double cost = road.distance;
            if (preference == Preference::time) cost = seconds;
            if (preference == Preference::accessible) {
                double uphill = std::max(0.0, slope);
                cost *= 1 + (bike ? 12 : 6) * uphill + 2 * std::abs(slope);
            }
            // 步行在路线接近时优先经过图书馆。优惠只用于比较路线，实际距离和耗时照常计算。
            if (!bike && to == library_id) {
                const double bonus = preference == Preference::time ? 20 : 25;
                cost -= std::min(bonus, cost / 2);
            }
            if (closed[from][to] || (bike && (!road.main || road.stairs))
                    || (preference == Preference::accessible && road.stairs)) {
                cost = infinity;
            }
            int index = 2 * i + direction;
            graph.arcs[index] = {{from, to, i, road.distance, seconds, grade}, graph.head[from],
                                 {bike && to == library_id, cost}};
            graph.head[from] = index;
        }
    }
    return graph;
}

struct Paths {
    std::array<RouteCost, place_count> cost;
    std::array<int, place_count> previous;
};

Paths shortest_paths(const Graph& graph, int start) {
    Paths paths;
    paths.cost.fill({0, infinity});
    paths.previous.fill(-1);
    paths.cost[start] = {};
    std::array<bool, place_count> visited{};
    for (int step = 0; step < place_count; ++step) {
        int current = -1;
        for (int i = 0; i < place_count; ++i) {
            if (!visited[i] && (current == -1 || paths.cost[i] < paths.cost[current])) current = i;
        }
        if (current < 0 || paths.cost[current].weight == infinity) break;
        visited[current] = true;
        for (int i = graph.head[current]; i != -1; i = graph.arcs[i].next) {
            const Arc& arc = graph.arcs[i];
            int to = arc.segment.to;
            const RouteCost candidate = paths.cost[current] + arc.cost;
            if (candidate < paths.cost[to]) {
                paths.cost[to] = candidate;
                paths.previous[to] = i;
            }
        }
    }
    return paths;
}

// 按输入顺序枚举最多 5! 种排列。各候选顺序共用关键地点的单源最短路结果。
bool sort_stops(const std::array<Paths, place_count>& paths, int start, int end,
                int* stops, int count) {
    std::array<int, max_stops> indices{}, best{};
    for (int i = 0; i < count; ++i) indices[i] = i;
    RouteCost best_cost{0, infinity};
    do {
        int current = start;
        RouteCost cost;
        for (int i = 0; i < count; ++i) {
            int next = stops[indices[i]];
            cost = cost + paths[current].cost[next];
            current = next;
        }
        cost = cost + paths[current].cost[end];
        if (cost < best_cost) {
            best_cost = cost;
            for (int i = 0; i < count; ++i) best[i] = stops[indices[i]];
        }
    } while (std::next_permutation(indices.begin(), indices.begin() + count));
    if (best_cost.weight == infinity) return false;
    std::copy_n(best.begin(), count, stops);
    return true;
}
} // namespace

NAV_EXPORT const Place* nav_places(int* count) {
    *count = place_count;
    return places;
}

NAV_EXPORT const Road* nav_roads(int* count) {
    *count = road_count;
    return roads;
}

// 返回写入的路段数；-1 表示不可达，-2 表示参数错误。stops 回传最终途经顺序。
NAV_EXPORT int nav_plan(int start, int end, int* stops, int stop_count, int bike,
                        int preference, int auto_order, const Slope* slopes, int slope_count,
                        const Closure* closures, int closure_count, Segment* segments,
                        int capacity, Totals* totals) {
    if (!valid_place(start) || !valid_place(end) || stop_count < 0 || stop_count > max_stops
        || (stop_count && !stops) || (bike != 0 && bike != 1) || preference < 0 || preference > 2
        || slope_count < 0 || slope_count > road_count || (slope_count && !slopes)
        || closure_count < 0 || closure_count > 2 * road_count || (closure_count && !closures)
        || !totals || !segments || capacity < 0) return -2;

    std::array<bool, place_count> used{};
    used[start] = used[end] = true;
    for (int i = 0; i < stop_count; ++i) {
        int stop = stops[i];
        if (!valid_place(stop) || used[stop]) return -2;
        used[stop] = true;
    }
    std::array<double, road_count> grades;
    for (int i = 0; i < road_count; ++i) grades[i] = roads[i].grade;
    for (int i = 0; i < slope_count; ++i) {
        const Slope& slope = slopes[i];
        if (slope.road < 0 || slope.road >= road_count || !std::isfinite(slope.grade)
                || std::abs(slope.grade) > 30) return -2;
        grades[slope.road] = slope.grade;
    }
    std::array<std::array<bool, place_count>, place_count> closed{};
    for (int i = 0; i < closure_count; ++i) {
        const Closure& entry = closures[i];
        if (!valid_place(entry.from) || !valid_place(entry.to)) return -2;
        closed[entry.from][entry.to] = true;
    }

    const Graph graph = build_graph(bike != 0, static_cast<Preference>(preference), grades, closed);
    std::array<Paths, place_count> paths{};
    paths[start] = shortest_paths(graph, start);
    for (int i = 0; i < stop_count; ++i) paths[stops[i]] = shortest_paths(graph, stops[i]);
    if (auto_order && stop_count > 1 && !sort_stops(paths, start, end, stops, stop_count)) return -1;

    *totals = {};
    int written = 0, source = start;
    for (int leg = 0; leg <= stop_count; ++leg) {
        int target = leg < stop_count ? stops[leg] : end;
        if (paths[source].cost[target].weight == infinity) return -1;
        // 沿前驱弧倒推，再按从起点到终点的方向写入输出缓冲区。
        std::array<int, place_count - 1> reverse_path;
        int length = 0;
        for (int at = target; at != source;) {
            int arc = paths[source].previous[at];
            reverse_path[length++] = arc;
            at = graph.arcs[arc].segment.from;
        }
        if (written + length > capacity) return -2;
        while (length > 0) {
            const Segment& segment = graph.arcs[reverse_path[--length]].segment;
            segments[written++] = segment;
            totals->distance += segment.distance;
            totals->seconds += segment.seconds;
        }
        if (leg < stop_count) totals->stop_minutes += places[target].stop_minutes;
        source = target;
    }
    return written;
}
