#include "nav/graph.hpp"

namespace nav
{

void graph_init(graph *g, uint32_t place_count) noexcept
{
    g->place_count = place_count;
    g->head = place_count > 0u ? new arc_node *[place_count] {} : nullptr;
}

void graph_add_arc(graph *g, graph_arc arc) noexcept
{
    g->head[arc.segment.from] = new arc_node{arc, g->head[arc.segment.from]};
}

void graph_free(graph *g) noexcept
{
    for (uint32_t i = 0u; i < g->place_count; ++i)
    {
        arc_node *cur = g->head[i];
        while (cur != nullptr)
        {
            arc_node *next = cur->next;
            delete cur;
            cur = next;
        }
    }
    delete[] g->head;
    g->place_count = 0u;
    g->head = nullptr;
}

} // namespace nav
