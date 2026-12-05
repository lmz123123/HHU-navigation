#include "nav/campus_catalog.hpp"

namespace nav {
namespace {

inline constexpr uint32_t max_skip_depth = 32u;
inline constexpr uint32_t max_road_distance_cm = 10000000u;

using parse_error = option<map_load_error>;

inline constexpr parse_error no_error = parse_error::none();

constexpr parse_error parse_err(map_load_error err) noexcept { return parse_error::make_some(err); }

struct byte_slice {
  const uint8_t *data;
  size_t length;

  bool equals(const char *literal) const noexcept {
    for (size_t i = 0u; i < length; ++i) {
      if (literal[i] == '\0' || static_cast<uint8_t>(literal[i]) != data[i]) {
        return false;
      }
    }
    return literal[length] == '\0';
  }
};

bool is_digit(uint8_t ch) noexcept { return ch >= '0' && ch <= '9'; }

bool is_number_tail(uint8_t ch) noexcept {
  return is_digit(ch) || ch == '.' || ch == 'e' || ch == 'E' || ch == '+' || ch == '-';
}

/// 逐字节扫描 JSON，只把导航需要的字段填进结构体，名称和地图几何等前端字段直接跳过。
struct json_cursor {
  const uint8_t *data;
  size_t length;
  size_t pos;

  bool eof() const noexcept { return pos >= length; }
  uint8_t peek() const noexcept { return data[pos]; }

  void skip_ws() noexcept {
    while (pos < length && (data[pos] == ' ' || data[pos] == '\t' || data[pos] == '\r' || data[pos] == '\n')) {
      ++pos;
    }
  }

  bool consume(uint8_t ch) noexcept {
    skip_ws();
    if (pos >= length || data[pos] != ch) {
      return false;
    }
    ++pos;
    return true;
  }

  bool consume_literal(const char *literal) noexcept {
    skip_ws();
    size_t i = 0u;
    while (literal[i] != '\0') {
      if (pos + i >= length || data[pos + i] != static_cast<uint8_t>(literal[i])) {
        return false;
      }
      ++i;
    }
    pos += i;
    return true;
  }

  bool parse_u32(uint32_t &out) noexcept {
    skip_ws();
    if (pos >= length || !is_digit(data[pos])) {
      return false;
    }
    // JSON 不允许数字带前导零（如 01）。
    if (data[pos] == '0') {
      ++pos;
      if (pos < length && is_digit(data[pos])) {
        return false;
      }
      out = 0u;
      return true;
    }
    uint32_t value = 0u;
    while (pos < length && is_digit(data[pos])) {
      const uint32_t digit = static_cast<uint32_t>(data[pos] - '0');
      // 乘 10 之前检查 uint32_t 溢出。
      if (value > (UINT32_MAX - digit) / 10u) {
        return false;
      }
      value = value * 10u + digit;
      ++pos;
    }
    out = value;
    return true;
  }

  bool parse_bool(bool &out) noexcept {
    if (consume_literal("true")) {
      out = true;
      return true;
    }
    if (consume_literal("false")) {
      out = false;
      return true;
    }
    return false;
  }

  bool parse_key(byte_slice &out) noexcept {
    if (!consume('"')) {
      return false;
    }
    const size_t start = pos;
    while (pos < length && data[pos] != '"') {
      if (data[pos] < 0x20u || data[pos] == '\\') {
        return false;
      }
      ++pos;
    }
    if (pos >= length) {
      return false;
    }
    out = {data + start, pos - start};
    ++pos;
    return true;
  }

  bool skip_string() noexcept {
    if (!consume('"')) {
      return false;
    }
    while (pos < length) {
      const uint8_t ch = data[pos++];
      if (ch == '"') {
        return true;
      }
      if (ch < 0x20u) {
        return false;
      }
      if (ch == '\\' && ++pos > length) {
        return false;
      }
    }
    return false;
  }

  bool skip_number() noexcept {
    skip_ws();
    if (pos < length && data[pos] == '-') {
      ++pos;
    }
    if (pos >= length || !is_digit(data[pos])) {
      return false;
    }
    while (pos < length && is_number_tail(data[pos])) {
      ++pos;
    }
    return true;
  }

  // 解析 open 和 close 包裹的逗号分隔列表。允许空列表，拒绝尾逗号。
  template <typename step_fn> parse_error parse_delimited(uint8_t open, uint8_t close, step_fn step) noexcept {
    if (!consume(open)) {
      return parse_err(map_load_error::invalid_json);
    }
    if (consume(close)) {
      return no_error;
    }
    for (;;) {
      if (const auto err = step(); err.is_some()) {
        return err;
      }
      if (consume(',')) {
        continue;
      }
      if (consume(close)) {
        return no_error;
      }
      return parse_err(map_load_error::invalid_json);
    }
  }

  template <typename field_fn> parse_error parse_object(field_fn on_field) noexcept {
    return parse_delimited('{', '}', [&]() noexcept -> parse_error {
      byte_slice key{};
      if (!parse_key(key) || !consume(':')) {
        return parse_err(map_load_error::invalid_json);
      }
      return on_field(key);
    });
  }

  /// 跳过当前位置的一个完整 JSON 值（用来忽略前端字段）。
  ///
  /// # Arguments
  /// - `depth`: 当前嵌套深度，超过 `max_skip_depth` 就报错。
  ///
  /// # Returns
  /// 跳过成功返回 `none()`，否则返回 `invalid_json`。
  parse_error skip_value(uint32_t depth) noexcept {
    if (depth >= max_skip_depth)
      return parse_err(map_load_error::invalid_json);
    skip_ws();
    if (eof())
      return parse_err(map_load_error::invalid_json);

    const uint8_t ch = peek();
    if (ch == '"')
      return skip_string() ? no_error : parse_err(map_load_error::invalid_json);
    if (ch == '[')
      return parse_delimited('[', ']', [&]() noexcept { return skip_value(depth + 1u); });
    if (ch == '{') {
      return parse_delimited('{', '}', [&]() noexcept {
        return (skip_string() && consume(':')) ? skip_value(depth + 1u) : parse_err(map_load_error::invalid_json);
      });
    }
    if (consume_literal("true") || consume_literal("false") || consume_literal("null") || skip_number())
      return no_error;
    return parse_err(map_load_error::invalid_json);
  }
};

parse_error read_u32(json_cursor &cur, uint32_t &dst) noexcept {
  return cur.parse_u32(dst) ? no_error : parse_err(map_load_error::invalid_json);
}

parse_error read_u32(json_cursor &cur, uint32_t &dst, bool &seen) noexcept {
  if (!cur.parse_u32(dst))
    return parse_err(map_load_error::invalid_json);
  seen = true;
  return no_error;
}

parse_error parse_place(json_cursor &cur, campus_catalog &catalog) noexcept {
  if (catalog.place_stops.count >= max_places)
    return parse_err(map_load_error::capacity_exceeded);
  minutes stop_duration{0u};

  const auto err = cur.parse_object([&](byte_slice key) noexcept -> parse_error {
    if (key.equals("stop_minutes"))
      return read_u32(cur, stop_duration.value);
    return cur.skip_value(0u);
  });
  if (err.is_some())
    return err;
  catalog.place_stops.push(stop_duration);
  return no_error;
}

parse_error parse_road(json_cursor &cur, campus_catalog &catalog) noexcept {
  if (catalog.roads.count >= max_roads)
    return parse_err(map_load_error::capacity_exceeded);
  road_info road{};
  bool has_from = false;
  bool has_to = false;
  bool has_distance = false;
  bool has_main = false;

  const auto err = cur.parse_object([&](byte_slice key) noexcept -> parse_error {
    bool flag = false;
    if (key.equals("from"))
      return read_u32(cur, road.from.value, has_from);
    if (key.equals("to"))
      return read_u32(cur, road.to.value, has_to);
    if (key.equals("distance_cm"))
      return read_u32(cur, road.distance.value, has_distance);
    if (key.equals("main")) {
      if (!cur.parse_bool(flag))
        return parse_err(map_load_error::invalid_json);
      road.kind = flag ? road_class::main_avenue : road_class::minor_path;
      has_main = true;
      return no_error;
    }
    if (key.equals("stairs")) {
      if (!cur.parse_bool(flag))
        return parse_err(map_load_error::invalid_json);
      road.surface = flag ? road_surface::stairs : road_surface::level;
      return no_error;
    }
    if (key.equals("delay"))
      return read_u32(cur, road.fixed_delay.value);
    return cur.skip_value(0u);
  });
  if (err.is_some())
    return err;
  if (!has_from || !has_to || !has_distance || !has_main)
    return parse_err(map_load_error::missing_field);
  catalog.roads.push(road);
  return no_error;
}

/// 校验解析出来的路网数据是否合法（非空地点表，无越界端点，无自环和重边，距离和度数在上限内）。
///
/// # Arguments
/// - `catalog`: 解析出来的地图数据。
///
/// # Returns
/// 全部满足返回 `true`。
bool validate_topology(const campus_catalog &catalog) noexcept {
  const uint32_t place_count = catalog.place_stops.count;
  if (place_count == 0u) {
    return false;
  }
  if (catalog.library_id.is_some() && catalog.library_id.value().value >= place_count) {
    return false;
  }

  // seen_mask[u] 的第 v 位记录 (u, v) 是否出现过（防重边），degree 统计每个点连了几条路。
  uint32_t degree[max_places]{};
  uint32_t seen_mask[max_places]{};
  for (const auto &road : catalog.roads) {
    if (road.from.value >= place_count || road.to.value >= place_count) {
      return false;
    }
    if (road.from == road.to || road.distance.value == 0u || road.distance.value > max_road_distance_cm) {
      return false;
    }
    const uint32_t to_bit = 1u << road.to.value;
    if ((seen_mask[road.from.value] & to_bit) != 0u) {
      return false;
    }
    seen_mask[road.from.value] |= to_bit;
    seen_mask[road.to.value] |= (1u << road.from.value);
    ++degree[road.from.value];
    ++degree[road.to.value];
  }

  for (uint32_t i = 0u; i < place_count; ++i) {
    if (degree[i] > max_place_degree) {
      return false;
    }
  }
  return true;
}

parse_error parse_root(json_cursor &cur, campus_catalog &catalog) noexcept {
  bool has_places = false;
  bool has_roads = false;

  const auto err = cur.parse_object([&](byte_slice key) noexcept -> parse_error {
    if (key.equals("library_id")) {
      if (cur.consume_literal("null")) {
        catalog.library_id = option<place_id>::none();
        return no_error;
      }
      uint32_t lib = 0u;
      if (!cur.parse_u32(lib)) {
        return parse_err(map_load_error::invalid_json);
      }
      catalog.library_id = option<place_id>::make_some({lib});
      return no_error;
    }
    if (key.equals("places")) {
      has_places = true;
      return cur.parse_delimited('[', ']', [&]() noexcept { return parse_place(cur, catalog); });
    }
    if (key.equals("roads")) {
      has_roads = true;
      return cur.parse_delimited('[', ']', [&]() noexcept { return parse_road(cur, catalog); });
    }
    return cur.skip_value(0u);
  });
  if (err.is_some()) {
    return err;
  }
  cur.skip_ws();
  if (!cur.eof()) {
    return parse_err(map_load_error::invalid_json);
  }
  if (!has_places || !has_roads) {
    return parse_err(map_load_error::missing_field);
  }
  if (!validate_topology(catalog)) {
    return parse_err(map_load_error::invalid_topology);
  }
  return no_error;
}

} // namespace

/// 解析校园 JSON 并校验路网，填入 `out_catalog`。出错时清空 `out_catalog`。
///
/// # Arguments
/// - `utf8_json`: UTF-8 JSON 字节指针。
/// - `byte_length`: JSON 字节长度。
/// - `out_catalog`: 输出目录。
///
/// # Returns
/// 成功返回地点数和道路数，失败返回对应的错误码。
map_load_outcome parse_campus_json(const uint8_t *utf8_json, size_t byte_length, campus_catalog &out_catalog) noexcept {
  out_catalog = {};
  if (utf8_json == nullptr || byte_length == 0u) {
    return map_load_outcome::make_err(map_load_error::invalid_json);
  }

  json_cursor cur{utf8_json, byte_length, 0u};
  // 哪一步失败都清空 out_catalog，不留半截数据。
  if (const auto err = parse_root(cur, out_catalog); err.is_some()) {
    out_catalog = {};
    return map_load_outcome::make_err(err.value());
  }
  return map_load_outcome::make_ok({out_catalog.place_stops.count, out_catalog.roads.count});
}

} // namespace nav
