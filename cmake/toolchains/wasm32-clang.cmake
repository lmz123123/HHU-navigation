# Freestanding WebAssembly (wasm32-wasip1) C++23 toolchain using Clang + WASI sysroot + wasm-ld.
set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_SYSTEM_PROCESSOR wasm32)

set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)

find_program(nav_clangxx_executable NAMES clang++ REQUIRED)
set(CMAKE_CXX_COMPILER "${nav_clangxx_executable}")
set(CMAKE_CXX_COMPILER_TARGET wasm32-wasip1)

if(NOT CMAKE_SYSROOT)
    set(CMAKE_SYSROOT "/usr/share/wasi-sysroot"
        CACHE PATH "Path to WASI sysroot providing freestanding C++23 libc++ headers")
endif()

set(CMAKE_CXX_FLAGS_INIT
    "-ffreestanding -nostdlib -fno-exceptions -fno-rtti -fno-threadsafe-statics -fvisibility=hidden -ffunction-sections -fdata-sections -mbulk-memory"
)
