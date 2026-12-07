# 河海大学常州校区校园导航

常州校区地图浏览与路线规划应用，寻路核心用 Freestanding C++23（WASI sysroot，零运行时 import）编译为 WebAssembly，前端用 TypeScript + React。

## 功能

- 卫星底图浏览、缩放和地点检索
- 步行 / 骑行路线规划，支持距离最短与无台阶偏好
- 最多 5 个途经点，支持按添加顺序或自动排最优顺序
- 地图点击或搜索路段设置单向 / 双向临时封路
- 图书馆与南北体育场按多入口场地处理，自动选最近门口

## 构建与运行

### 本机 C++ 单元测试

```bash
cmake --preset native-debug
cmake --build --preset native-debug
ctest --preset native-debug
```

### 编译 WebAssembly

需要支持 `wasm32-wasip1` 的 `clang++`、WASI sysroot（如 `wasi-libc` + `wasi-libc++`，默认 `/usr/share/wasi-sysroot`，可通过 `-DCMAKE_SYSROOT=...` 指定）和 `wasm-ld`（或 `rust-lld`），产物会输出到 `web/public/wasm/campus_nav.wasm`：

```bash
cmake --preset wasm32-release
cmake --build --preset wasm32-release
```

若使用 `rust-lld`：

```bash
cmake --preset wasm32-release \
  -Dnav_wasm_linker="$(find ~/.rustup -name rust-lld | head -n 1)" \
  -Dnav_wasm_linker_extra_flags="-flavor;wasm"
cmake --build --preset wasm32-release
```

### 前端测试与启动

```bash
cd web
pnpm install
pnpm test
pnpm build
pnpm dev
```
