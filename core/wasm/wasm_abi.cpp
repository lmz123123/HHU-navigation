#include "wasm_abi.hpp"

#ifdef nav_target_wasm
#include <stddef.h>

extern "C" unsigned char __heap_base;

namespace
{

struct heap_block
{
    size_t size;
    heap_block *next;
};

constexpr size_t heap_align = 8u;
constexpr size_t wasm_page_bytes = 65536u;
constexpr size_t block_header_size = (sizeof(heap_block) + heap_align - 1u) & ~(heap_align - 1u);
constexpr size_t max_wasm_alloc = 0x40000000u;

heap_block *free_list_head = nullptr;
uintptr_t heap_brk = 0u;
uintptr_t heap_end = 0u;

size_t align_up(size_t n, size_t align) noexcept
{
    return (n + align - 1u) & ~(align - 1u);
}

void *wasm_alloc(size_t raw_size) noexcept
{
    if (raw_size > max_wasm_alloc)
    {
        __builtin_trap();
    }
    const size_t size = align_up(raw_size == 0u ? heap_align : raw_size, heap_align);

    // 首次适应扫描空闲链表，块足够大时原地拆分剩余空间。
    heap_block **prev = &free_list_head;
    for (heap_block *cur = free_list_head; cur != nullptr; prev = &cur->next, cur = cur->next)
    {
        if (cur->size < size)
        {
            continue;
        }
        if (cur->size >= size + block_header_size + heap_align)
        {
            auto *rem =
                reinterpret_cast<heap_block *>(reinterpret_cast<unsigned char *>(cur) + block_header_size + size);
            rem->size = cur->size - size - block_header_size;
            rem->next = cur->next;
            *prev = rem;
            cur->size = size;
        }
        else
        {
            *prev = cur->next;
        }
        cur->next = nullptr;
        return reinterpret_cast<unsigned char *>(cur) + block_header_size;
    }

    // 空闲链表无合适块：从 __heap_base 向上分配，不足时按 64 KiB 页扩容线性内存。
    if (heap_brk == 0u)
    {
        heap_brk = align_up(reinterpret_cast<uintptr_t>(&__heap_base), heap_align);
        heap_end = static_cast<uintptr_t>(__builtin_wasm_memory_size(0)) * wasm_page_bytes;
    }

    const size_t total = block_header_size + size;
    const size_t avail = static_cast<size_t>(heap_end - heap_brk);
    if (total > avail)
    {
        const size_t deficit = total - avail;
        const size_t pages = (deficit + wasm_page_bytes - 1u) / wasm_page_bytes;
        if (__builtin_wasm_memory_grow(0, pages) == static_cast<size_t>(-1))
        {
            __builtin_trap();
        }
        heap_end += static_cast<uintptr_t>(pages) * wasm_page_bytes;
    }

    auto *blk = reinterpret_cast<heap_block *>(heap_brk);
    heap_brk += static_cast<uintptr_t>(total);
    blk->size = size;
    blk->next = nullptr;
    return reinterpret_cast<unsigned char *>(blk) + block_header_size;
}

void wasm_free(void *ptr) noexcept
{
    if (ptr == nullptr)
    {
        return;
    }
    auto *blk = reinterpret_cast<heap_block *>(static_cast<unsigned char *>(ptr) - block_header_size);

    // 按地址升序插入空闲链表并与前后相邻空闲块合并，避免反复规划产生碎片。
    heap_block *prev = nullptr;
    heap_block *cur = free_list_head;
    while (cur != nullptr && cur < blk)
    {
        prev = cur;
        cur = cur->next;
    }

    blk->next = cur;
    if (prev == nullptr)
    {
        free_list_head = blk;
    }
    else
    {
        prev->next = blk;
    }

    if (cur != nullptr && reinterpret_cast<unsigned char *>(blk) + block_header_size + blk->size ==
                              reinterpret_cast<unsigned char *>(cur))
    {
        blk->size += block_header_size + cur->size;
        blk->next = cur->next;
    }
    if (prev != nullptr && reinterpret_cast<unsigned char *>(prev) + block_header_size + prev->size ==
                               reinterpret_cast<unsigned char *>(blk))
    {
        prev->size += block_header_size + blk->size;
        prev->next = blk->next;
    }
}

} // namespace

// 裸 wasm32 无 sysroot / 无 libc：由内置空闲链表堆提供全局 new/delete。
void *operator new(size_t size)
{
    return wasm_alloc(size);
}

void *operator new[](size_t size)
{
    return wasm_alloc(size);
}

void operator delete(void *ptr) noexcept
{
    wasm_free(ptr);
}

void operator delete(void *ptr, size_t) noexcept
{
    wasm_free(ptr);
}

void operator delete[](void *ptr) noexcept
{
    wasm_free(ptr);
}

void operator delete[](void *ptr, size_t) noexcept
{
    wasm_free(ptr);
}
#endif

namespace
{

/// WASM 线性内存收发帧缓冲（仅内部使用，不可拷贝/移动，析构自动释放）。
struct u32_buffer
{
    uint32_t *data = nullptr;
    uint32_t count = 0u;

    u32_buffer() noexcept = default;

    ~u32_buffer() noexcept
    {
        delete[] data;
    }

    u32_buffer(const u32_buffer &) = delete;
    u32_buffer &operator=(const u32_buffer &) = delete;

    void alloc(uint32_t word_count) noexcept
    {
        delete[] data;
        data = word_count > 0u ? new uint32_t[word_count]{} : nullptr;
        count = word_count;
    }
};

struct wasm_state
{
    nav::campus_catalog catalog;
    u32_buffer input_buf;
    u32_buffer output_buf;
};

wasm_state &get_arena() noexcept
{
#ifdef nav_target_wasm
    static wasm_state *arena = nullptr;
    if (arena == nullptr)
    {
        arena = new wasm_state{};
    }
    return *arena;
#else
    static wasm_state arena{};
    return arena;
#endif
}

const uint32_t *write_err(uint32_t code) noexcept
{
    wasm_state &arena = get_arena();
    arena.output_buf.alloc(2u);
    arena.output_buf.data[0] = 1u;
    arena.output_buf.data[1] = code;
    return arena.output_buf.data;
}

const uint32_t *write_plan_err(nav::plan_outcome outcome) noexcept
{
    return write_err(static_cast<uint32_t>(outcome) - 1u);
}

} // namespace

extern "C"
{

    nav_wasm_export("nav_wasm_init") uint32_t nav_wasm_init(void)
    {
        return nav::wasm_abi_version;
    }

    /// 分配 `word_count` 个 `uint32_t` 的输入缓冲并返回基址（调用后前端须重新获取 `memory.buffer`）。
    nav_wasm_export("nav_wasm_input_buf") uint32_t *nav_wasm_input_buf(uint32_t word_count)
    {
        wasm_state &arena = get_arena();
        arena.input_buf.alloc(word_count);
        return arena.input_buf.data;
    }

    /// 解码并校验输入缓冲里的动态路网帧：`[place_count, road_count, lib_count, stops..., lib_ids..., roads(6w)...]`。
    /// 返回输出帧指针：成功 `[0, place_count, road_count]`，失败 `[1, map_load_error]`。
    nav_wasm_export("nav_wasm_load_map") const uint32_t *nav_wasm_load_map(uint32_t word_count)
    {
        wasm_state &arena = get_arena();
        arena.catalog.reset();
        if (word_count < 3u || word_count > arena.input_buf.count)
        {
            return write_err(static_cast<uint32_t>(nav::map_load_error::invalid_input));
        }

        const uint32_t *in = arena.input_buf.data;
        const uint32_t place_count = in[0];
        const uint32_t road_count = in[1];
        const uint32_t lib_count = in[2];
        const uint64_t expected_words = 3ull + place_count + lib_count + static_cast<uint64_t>(road_count) * 6ull;
        if (expected_words != word_count)
        {
            return write_err(static_cast<uint32_t>(nav::map_load_error::invalid_input));
        }
        if (place_count == 0u)
        {
            return write_err(static_cast<uint32_t>(nav::map_load_error::invalid_topology));
        }

        arena.catalog.alloc_places(place_count);

        uint32_t cursor = 3u;
        for (uint32_t i = 0u; i < place_count; ++i)
        {
            arena.catalog.place_stops[i] = in[cursor++];
        }
        for (uint32_t i = 0u; i < lib_count; ++i)
        {
            const nav::place_id id = in[cursor++];
            if (id >= place_count)
            {
                arena.catalog.reset();
                return write_err(static_cast<uint32_t>(nav::map_load_error::invalid_topology));
            }
            arena.catalog.library_nodes[id] = 1u;
        }
        for (uint32_t i = 0u; i < road_count; ++i)
        {
            nav::road_info road{};
            road.from = in[cursor++];
            road.to = in[cursor++];
            road.distance = in[cursor++];
            const uint32_t kind_raw = in[cursor++];
            const uint32_t surface_raw = in[cursor++];
            road.fixed_delay = in[cursor++];
            if (road.from >= place_count || road.to >= place_count || road.from == road.to || road.distance == 0u ||
                kind_raw > 1u || surface_raw > 1u)
            {
                arena.catalog.reset();
                return write_err(static_cast<uint32_t>(nav::map_load_error::invalid_topology));
            }
            road.is_main_avenue = (kind_raw != 0u);
            road.has_stairs = (surface_raw != 0u);
            nav::list_push_back(&arena.catalog.roads, road);
        }

        arena.output_buf.alloc(3u);
        arena.output_buf.data[0] = 0u;
        arena.output_buf.data[1] = place_count;
        arena.output_buf.data[2] = road_count;
        return arena.output_buf.data;
    }

    /// 解码输入缓冲里的规划请求帧并执行寻路：
    /// 输入 `[start, end, mode, pref, order, wp_count, closure_count, wps..., closures(2w)...]`；
    /// 输出成功 `[0, dist, time, stop_time, wp_count, seg_count, ordered_wps..., segs(5w)...]`，失败 `[1,
    /// plan_failure]`。
    nav_wasm_export("nav_wasm_plan_execute") const uint32_t *nav_wasm_plan_execute(uint32_t word_count)
    {
        wasm_state &arena = get_arena();
        if (word_count < 7u || word_count > arena.input_buf.count)
        {
            return write_plan_err(nav::plan_outcome::invalid_input);
        }

        const uint32_t *in = arena.input_buf.data;
        const uint32_t wp_count = in[5];
        const uint32_t closure_count = in[6];
        const uint64_t expected_words = 7ull + wp_count + static_cast<uint64_t>(closure_count) * 2ull;
        if (expected_words != word_count)
        {
            return write_plan_err(nav::plan_outcome::invalid_input);
        }

        if (in[2] > 1u || in[3] > 1u || in[4] > 1u)
        {
            return write_plan_err(nav::plan_outcome::invalid_input);
        }

        nav::plan_request req{};
        req.start = in[0];
        req.end = in[1];
        req.policy.is_bike = (in[2] != 0u);
        req.policy.prefer_smooth = (in[3] != 0u);
        req.optimize_order = (in[4] != 0u);

        uint32_t cursor = 7u;
        for (uint32_t i = 0u; i < wp_count; ++i)
        {
            nav::list_push_back(&req.waypoints, in[cursor++]);
        }
        for (uint32_t i = 0u; i < closure_count; ++i)
        {
            const nav::place_id from = in[cursor++];
            const nav::place_id to = in[cursor++];
            nav::list_push_back(&req.closures, nav::directed_edge{from, to});
        }

        nav::planned_route route{};
        const nav::plan_outcome outcome = nav::plan_route(arena.catalog, req, route);
        if (outcome != nav::plan_outcome::ok)
        {
            return write_plan_err(outcome);
        }

        arena.output_buf.alloc(6u + route.waypoints.count + route.segments.count * 5u);
        uint32_t *out_data = arena.output_buf.data;
        uint32_t out = 0u;
        out_data[out++] = 0u;
        out_data[out++] = route.totals.total_distance;
        out_data[out++] = route.totals.travel_time;
        out_data[out++] = route.totals.waypoint_stop_time;
        out_data[out++] = route.waypoints.count;
        out_data[out++] = route.segments.count;
        for (uint32_t i = 0u; i < route.waypoints.count; ++i)
        {
            out_data[out++] = route.waypoints.places[i];
        }
        for (const auto *cur = route.segments.head.next; cur != nullptr; cur = cur->next)
        {
            const nav::route_segment &seg = cur->value;
            out_data[out++] = seg.from;
            out_data[out++] = seg.to;
            out_data[out++] = seg.road;
            out_data[out++] = seg.distance;
            out_data[out++] = seg.travel_time;
        }
        return out_data;
    }

} // extern "C"
