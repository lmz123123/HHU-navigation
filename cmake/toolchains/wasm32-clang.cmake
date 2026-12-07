# Freestanding WebAssembly (bare wasm32-unknown-unknown) C++23 toolchain using Clang + wasm-ld, zero sysroot.
set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_SYSTEM_PROCESSOR wasm32)

set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)

find_program(nav_clangxx_executable NAMES clang++ REQUIRED)
set(CMAKE_CXX_COMPILER "${nav_clangxx_executable}")
set(CMAKE_CXX_COMPILER_TARGET wasm32-unknown-unknown)

set(CMAKE_CXX_FLAGS_INIT
    "-ffreestanding -nostdlib -nostdinc++ -fno-exceptions -fno-rtti -fno-threadsafe-statics -fvisibility=hidden -ffunction-sections -fdata-sections -mbulk-memory"
)
