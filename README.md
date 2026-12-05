# 河海大学校园导航（Freestanding C++20 WebAssembly + TypeScript）

在浏览器中查看河海大学常州校区地图、按地点名称检索选点、规划步行或骑行路线，并支持最多 5 个途经点自动排序与单向/双向临时封路。

## 架构概览

- **单一地图数据源（`web/public/assets/campus.json`）**：地点属性、路网边权与 SVG 几何路径统一维护在单份 JSON 中，启动时由浏览器与 WASM 核心共同加载，消除前后端数据双份维护。
- **无 STL 的 Freestanding C++20 导航核心（`core/`）**：`-nostdlib -nostdinc++ -fno-exceptions -fno-rtti -mbulk-memory`，全 `snake_case` 命名与 Rustdoc 风格注释。内置零堆分配的单遍 JSON 解析器直接填充定容 `campus_catalog` 并在加载期一次性完成拓扑校验；以标准布局模板 `strong_u32<tag>`、`option<t>`、`expected<t, e>` 与 `fixed_vec<t, cap>` 表达领域单位与代数和类型。
- **零拷贝 WebAssembly ABI（`core/wasm/`）**：`extern "C"` 直接导出标准布局的 `expected<map_summary, map_load_error>` 与 `expected<planned_route, plan_failure>`，核心只处理数值 ID 与物理指标，无字符串存储、无动态内存分配、0 外部导入，TS 侧通过泛型 `decode_expected` 解码。
- **TypeScript 前端（`web/`）**：React + Vite + Tailwind CSS v4 + `@headlessui/react` + `react-zoom-pan-pinch` + `sonner`，将纯领域逻辑（`web/src/domain/`）、WASM 编解码桥接（`web/src/wasm/`）与展示组件（`web/src/components/`）解耦。

## 目录结构

```text
CMakeLists.txt                   # C++20 核心、本机 CTest、freestanding wasm32 构建定义
CMakePresets.json                # native-debug / native-release / wasm32-release 预设
cmake/toolchains/wasm32-clang.cmake
core/
  include/nav/                   # 泛型代数类型（algebra.hpp）、目录与路由接口
  src/domain/                    # 单遍 JSON 地图解析与拓扑校验（campus_json.cpp）、通行策略
  src/routing/                   # 建图、Dijkstra、途经点排列优化、总规划器
  wasm/                          # 静态工作区 extern "C" WASM ABI
  tests/                         # 零依赖 C++20 本机单元测试（直接加载 campus.json）
web/
  public/assets/campus-plan.jpg  # 常州校区底图
  public/assets/campus.json      # 统一校园地点、路网与 SVG 几何数据
  public/wasm/campus_nav.wasm    # CMake wasm32-release 生成的 WASM 产物
  src/domain/                    # 纯 TypeScript 领域类型、格式化、SVG 几何、状态归约器
  src/wasm/                      # 泛型 option/expected 编解码、WASM 与地图加载器
  src/components/                # 地图交互、路线规划、道路封控 UI 组件
  src/__tests__/                 # Vitest 集成与领域单元测试
```

## 构建与运行

### 1. 本机 C++20 编译与单元测试（含 ASan + UBSan）

```bash
cmake --preset native-debug
cmake --build --preset native-debug
ctest --preset native-debug
```

### 2. 编译 WebAssembly 模块（`campus_nav.wasm`）

需要 `clang++`（支持 `wasm32` 目标）与 `wasm-ld`（如 Arch/Debian 的 `lld`）：

```bash
cmake --preset wasm32-release
cmake --build --preset wasm32-release
```

若系统未安装 `wasm-ld` 但有 `rust-lld`，可通过 CMake 变量指定链接器：

```bash
cmake --preset wasm32-release \
  -Dnav_wasm_linker="$(find ~/.rustup -name rust-lld | head -n 1)" \
  -Dnav_wasm_linker_extra_flags="-flavor;wasm"
cmake --build --preset wasm32-release
```

构建完成后自动输出至 `web/public/wasm/campus_nav.wasm`，并在各构建目录导出 `compile_commands.json`。

### 3. 启动前端开发服务器与运行前端测试

```bash
cd web
pnpm install
pnpm test        # 运行 Vitest（含真实 WASM + campus.json 集成与领域状态测试）
pnpm build       # TypeScript 类型检查 + Vite 生产打包
pnpm dev         # 启动本地服务（默认 http://127.0.0.1:8080）
```
