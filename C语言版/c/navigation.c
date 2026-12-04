#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#ifdef _WIN32
#define NAV_EXPORT __declspec(dllexport)
#else
#define NAV_EXPORT __attribute__((visibility("default")))
#endif

/* Keep the field order and sizes used by the Python ctypes binding. */
typedef struct {
    const char *name;
    const char *group;
    int stop_minutes;
} Place;

typedef struct {
    int from, to, distance, main;
    double reserved;
    int delay, stairs;
} Road;

typedef struct {
    int from, to;
} Closure;

typedef struct {
    int from, to, road, distance, seconds;
    double reserved;
} Segment;

typedef struct {
    int distance, seconds, stop_minutes;
} Totals;

static const Place places[] = {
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

// 从、至、米数、大路；其后可选保留字段（0）、固定延时（秒）、台阶。
// 底图约 64 像素对应 100 米。既有米数向折线估算值小幅修正（每段最多 15%）。
static const Road roads[] = {
    {0, 5, 207, 1, 0, 0, 0}, {0, 11, 251, 1, 0, 0, 0}, {0, 16, 321, 1, 0, 0, 0}, {1, 15, 184, 0, 0, 0, 1},
    {1, 14, 217, 1, 0, 0, 0}, {1, 8, 368, 0, 0, 90, 1}, {2, 17, 264, 1, 0, 0, 0}, {2, 18, 188, 1, 0, 0, 0},
    {2, 21, 89, 1, 0, 0, 0}, {3, 20, 381, 1, 0, 0, 0}, {3, 22, 241, 1, 0, 0, 0}, {3, 23, 483, 0, 0, 0, 0},
    {5, 4, 127, 1, 0, 0, 0}, {5, 11, 160, 0, 0, 0, 0}, {5, 24, 218, 0, 0, 0, 0}, {5, 8, 244, 1, 0, 0, 0},
    {4, 6, 126, 1, 0, 0, 0}, {4, 7, 178, 1, 0, 0, 0}, {4, 24, 230, 0, 0, 0, 0}, {6, 7, 166, 0, 0, 0, 0},
    {6, 16, 253, 1, 0, 0, 0}, {6, 17, 218, 1, 0, 0, 0}, {6, 24, 120, 0, 0, 0, 0}, {7, 9, 382, 1, 0, 0, 0},
    {7, 18, 423, 1, 0, 0, 0}, {7, 22, 266, 1, 0, 0, 0}, {7, 24, 149, 1, 0, 0, 0}, {8, 9, 153, 1, 0, 0, 0},
    {8, 12, 207, 1, 0, 0, 0}, {8, 15, 218, 1, 0, 0, 0}, {9, 10, 172, 1, 0, 0, 0}, {9, 14, 220, 1, 0, 0, 0},
    {10, 20, 184, 1, 0, 0, 0}, {10, 22, 541, 0, 0, 0, 0}, {12, 13, 172, 1, 0, 0, 0}, {13, 14, 287, 1, 0, 0, 0},
    {13, 15, 207, 0, 0, 0, 0}, {14, 20, 143, 0, 0, 0, 0}, {16, 17, 145, 1, 0, 0, 0}, {17, 18, 226, 0, 0, 0, 0},
    {18, 19, 164, 1, 0, 0, 0}, {18, 21, 142, 0, 0, 0, 0}, {19, 23, 209, 1, 0, 0, 0}, {20, 22, 598, 0, 0, 0, 0},
    {22, 23, 158, 1, 0, 0, 0}, {22, 24, 162, 0, 0, 0, 0}, {4, 8, 252, 1, 0, 0, 0}, {6, 21, 345, 0, 0, 0, 0},
    {7, 3, 243, 1, 0, 0, 0}, {12, 11, 192, 1, 0, 0, 0}, {4, 19, 457, 1, 0, 0, 0},
    {14, 15, 40, 0, 0, 0, 0}, {8, 10, 55, 0, 0, 0, 0}, {18, 23, 40, 0, 0, 0, 0}, {19, 22, 140, 0, 0, 0, 0},
    {4, 9, 303, 1, 0, 0, 0}, {4, 23, 497, 1, 0, 0, 0},
};

enum {
    PLACE_COUNT = sizeof places / sizeof places[0],
    ROAD_COUNT = sizeof roads / sizeof roads[0],
    MAX_STOPS = 5,
    LIBRARY_ID = 4,
    PREFERENCE_DISTANCE = 0,
    PREFERENCE_ACCESSIBLE = 2
};

typedef struct {
    int library_visits;
    double weight;
} RouteCost;

typedef struct {
    Segment segment;
    int next;
    RouteCost cost;
} Arc;

typedef struct {
    int head[PLACE_COUNT];
    Arc arcs[2 * ROAD_COUNT];
} Graph;

typedef struct {
    RouteCost cost[PLACE_COUNT];
    int previous[PLACE_COUNT];
} Paths;

/* A finite cost always takes priority. For cycling, avoid the library first. */
static bool cost_less(RouteCost left, RouteCost right) {
    if (left.weight == INFINITY || right.weight == INFINITY) {
        return left.weight < right.weight;
    }
    if (left.library_visits != right.library_visits) {
        return left.library_visits < right.library_visits;
    }
    return left.weight < right.weight;
}

static RouteCost add_cost(RouteCost left, RouteCost right) {
    return (RouteCost){left.library_visits + right.library_visits,
                       left.weight + right.weight};
}

static bool valid_place(int id) {
    return id >= 0 && id < PLACE_COUNT;
}

static void build_graph(Graph *graph, bool bike, int preference,
                        bool closed[PLACE_COUNT][PLACE_COUNT]) {
    for (int i = 0; i < PLACE_COUNT; ++i) {
        graph->head[i] = -1;
    }

    const double speed = bike ? 4.20 : 1.25;
    for (int i = 0; i < ROAD_COUNT; ++i) {
        const Road *road = &roads[i];
        const int seconds = (int)ceil(road->distance / speed) + road->delay;
        for (int direction = 0; direction < 2; ++direction) {
            int from = direction == 0 ? road->from : road->to;
            int to = direction == 0 ? road->to : road->from;
            double cost = road->distance;
            if (preference == PREFERENCE_ACCESSIBLE && !road->main) {
                cost *= 1.20;
            }
            if (!bike && to == LIBRARY_ID) {
                cost -= fmin(25.0, cost / 2);
            }
            if (closed[from][to] || (bike && (!road->main || road->stairs))
                    || (preference == PREFERENCE_ACCESSIBLE && road->stairs)) {
                cost = INFINITY;
            }

            int index = 2 * i + direction;
            graph->arcs[index] = (Arc){{from, to, i, road->distance, seconds, 0},
                                      graph->head[from], {bike && to == LIBRARY_ID, cost}};
            graph->head[from] = index;
        }
    }
}

static void shortest_paths(const Graph *graph, int start, Paths *paths) {
    bool visited[PLACE_COUNT] = {false};
    for (int i = 0; i < PLACE_COUNT; ++i) {
        paths->cost[i] = (RouteCost){0, INFINITY};
        paths->previous[i] = -1;
    }
    paths->cost[start] = (RouteCost){0, 0};

    for (int step = 0; step < PLACE_COUNT; ++step) {
        int current = -1;
        for (int i = 0; i < PLACE_COUNT; ++i) {
            if (!visited[i] && (current == -1 || cost_less(paths->cost[i], paths->cost[current]))) {
                current = i;
            }
        }
        if (current < 0 || paths->cost[current].weight == INFINITY) {
            break;
        }

        visited[current] = true;
        for (int i = graph->head[current]; i != -1; i = graph->arcs[i].next) {
            const Arc *arc = &graph->arcs[i];
            int to = arc->segment.to;
            RouteCost candidate = add_cost(paths->cost[current], arc->cost);
            if (cost_less(candidate, paths->cost[to])) {
                paths->cost[to] = candidate;
                paths->previous[to] = i;
            }
        }
    }
}

static void swap_indices(int *left, int *right) {
    int value = *left;
    *left = *right;
    *right = value;
}

static bool next_permutation(int *indices, int count) {
    int pivot = count - 2;
    while (pivot >= 0 && indices[pivot] >= indices[pivot + 1]) {
        --pivot;
    }
    if (pivot < 0) {
        return false;
    }

    int successor = count - 1;
    while (indices[successor] <= indices[pivot]) {
        --successor;
    }
    swap_indices(&indices[pivot], &indices[successor]);
    for (int left = pivot + 1, right = count - 1; left < right; ++left, --right) {
        swap_indices(&indices[left], &indices[right]);
    }
    return true;
}

/* Keep the original order on ties by visiting permutations lexicographically. */
static bool sort_stops(const Paths paths[PLACE_COUNT], int start, int end,
                       int *stops, int count) {
    int indices[MAX_STOPS];
    int best[MAX_STOPS];
    for (int i = 0; i < count; ++i) {
        indices[i] = i;
    }

    RouteCost best_cost = {0, INFINITY};
    do {
        int current = start;
        RouteCost cost = {0, 0};
        for (int i = 0; i < count; ++i) {
            int next = stops[indices[i]];
            cost = add_cost(cost, paths[current].cost[next]);
            current = next;
        }
        cost = add_cost(cost, paths[current].cost[end]);
        if (cost_less(cost, best_cost)) {
            best_cost = cost;
            for (int i = 0; i < count; ++i) {
                best[i] = stops[indices[i]];
            }
        }
    } while (next_permutation(indices, count));

    if (best_cost.weight == INFINITY) {
        return false;
    }
    memcpy(stops, best, (size_t)count * sizeof *stops);
    return true;
}

static uint32_t hash_name(const char *name) {
    uint32_t hash = UINT32_C(2166136261);
    for (const unsigned char *byte = (const unsigned char *)name; *byte; ++byte) {
        hash ^= *byte;
        hash *= UINT32_C(16777619);
    }
    return hash;
}

static int next_slot(int slot, int capacity) {
    return slot + 1 == capacity ? 0 : slot + 1;
}

NAV_EXPORT const Place *nav_places(int *count) {
    *count = PLACE_COUNT;
    return places;
}

/* The caller keeps the index alive. A zero slot is empty. */
NAV_EXPORT int nav_build_name_index(int *slots, int capacity) {
    if (!slots || capacity <= PLACE_COUNT) {
        return -1;
    }

    for (int slot = 0; slot < capacity; ++slot) {
        slots[slot] = 0;
    }
    for (int id = 0; id < PLACE_COUNT; ++id) {
        int slot = (int)(hash_name(places[id].name) % (uint32_t)capacity);
        while (slots[slot] != 0) {
            slot = next_slot(slot, capacity);
        }
        slots[slot] = id + 1;
    }
    return 0;
}

NAV_EXPORT int nav_find_place(const char *name, const int *slots, int capacity) {
    if (!name || !slots || capacity <= PLACE_COUNT) {
        return -1;
    }

    int slot = (int)(hash_name(name) % (uint32_t)capacity);
    for (int probe = 0; probe < capacity; ++probe) {
        int stored = slots[slot];
        if (stored < 1 || stored > PLACE_COUNT) {
            return -1;
        }
        int id = stored - 1;
        if (strcmp(places[id].name, name) == 0) {
            return id;
        }
        slot = next_slot(slot, capacity);
    }
    return -1;
}

NAV_EXPORT const Road *nav_roads(int *count) {
    *count = ROAD_COUNT;
    return roads;
}

/* Return the segment count, -1 for unreachable or -2 for invalid input. */
NAV_EXPORT int nav_plan(int start, int end, int *stops, int stop_count, int bike,
                        int preference, int auto_order, const void *reserved, int reserved_count,
                        const Closure *closures, int closure_count, Segment *segments,
                        int capacity, Totals *totals) {
    (void)reserved;
    (void)reserved_count;
    if (!valid_place(start) || !valid_place(end) || stop_count < 0 || stop_count > MAX_STOPS
        || (stop_count && !stops) || (bike != 0 && bike != 1)
        || (preference != PREFERENCE_DISTANCE && preference != PREFERENCE_ACCESSIBLE)
        || closure_count < 0 || closure_count > 2 * ROAD_COUNT || (closure_count && !closures)
        || !totals || !segments || capacity < 0) {
        return -2;
    }

    bool used[PLACE_COUNT] = {false};
    used[start] = used[end] = true;
    for (int i = 0; i < stop_count; ++i) {
        int stop = stops[i];
        if (!valid_place(stop) || used[stop]) {
            return -2;
        }
        used[stop] = true;
    }

    bool closed[PLACE_COUNT][PLACE_COUNT] = {{false}};
    for (int i = 0; i < closure_count; ++i) {
        const Closure *entry = &closures[i];
        if (!valid_place(entry->from) || !valid_place(entry->to)) {
            return -2;
        }
        closed[entry->from][entry->to] = true;
    }

    Graph graph;
    build_graph(&graph, bike != 0, preference, closed);
    Paths paths[PLACE_COUNT];
    shortest_paths(&graph, start, &paths[start]);
    for (int i = 0; i < stop_count; ++i) {
        shortest_paths(&graph, stops[i], &paths[stops[i]]);
    }
    if (auto_order && stop_count > 1 && !sort_stops(paths, start, end, stops, stop_count)) {
        return -1;
    }

    *totals = (Totals){0};
    int written = 0;
    int source = start;
    for (int leg = 0; leg <= stop_count; ++leg) {
        int target = leg < stop_count ? stops[leg] : end;
        if (paths[source].cost[target].weight == INFINITY) {
            return -1;
        }

        int reverse_path[PLACE_COUNT - 1];
        int length = 0;
        for (int at = target; at != source;) {
            int arc = paths[source].previous[at];
            reverse_path[length++] = arc;
            at = graph.arcs[arc].segment.from;
        }
        if (length > capacity - written) {
            return -2;
        }

        while (length > 0) {
            Segment segment = graph.arcs[reverse_path[--length]].segment;
            segments[written++] = segment;
            totals->distance += segment.distance;
            totals->seconds += segment.seconds;
        }
        if (leg < stop_count) {
            totals->stop_minutes += places[target].stop_minutes;
        }
        source = target;
    }
    return written;
}
