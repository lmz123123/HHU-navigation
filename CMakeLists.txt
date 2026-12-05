cmake_minimum_required(VERSION 3.24)

project(hhu_campus_navigation VERSION 3.0.0 LANGUAGES CXX)

option(nav_build_tests "Build native C++20 unit tests" ON)
option(nav_enable_sanitizers "Enable ASan and UBSan for native builds" OFF)

set(nav_wasm_output_dir "${CMAKE_SOURCE_DIR}/web/public/wasm"
    CACHE PATH "Directory where the compiled campus_nav.wasm artifact is copied")
set(nav_wasm_linker ""
    CACHE FILEPATH "Optional path to wasm-ld (or rust-lld with nav_wasm_linker_extra_flags)")
set(nav_wasm_linker_extra_flags ""
    CACHE STRING "Optional semicolon-separated extra flags passed first to nav_wasm_linker")

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

function(nav_apply_strict_cxx_flags target_name)
    if(MSVC)
        target_compile_options(${target_name} PRIVATE /W4 /WX /GR- /EHs-c-)
    else()
        target_compile_options(${target_name} PRIVATE
            -Wall
            -Wextra
            -Wpedantic
            -Wshadow
            -Wconversion
            -Wsign-conversion
            -fno-exceptions
            -fno-rtti
            -Werror
        )
    endif()
endfunction()

set(nav_core_sources
    core/src/domain/campus_json.cpp
    core/src/domain/edge_policy.cpp
    core/src/routing/dijkstra.cpp
    core/src/routing/graph_build.cpp
    core/src/routing/planner.cpp
    core/src/routing/waypoint_order.cpp
)

if(CMAKE_SYSTEM_PROCESSOR STREQUAL "wasm32")
    if(nav_wasm_linker)
        set(_wasm_ld "${nav_wasm_linker}")
    else()
        find_program(_wasm_ld NAMES wasm-ld REQUIRED)
    endif()

    add_library(campus_nav_wasm_objects OBJECT
        ${nav_core_sources}
        core/wasm/wasm_abi.cpp
    )
    target_include_directories(campus_nav_wasm_objects PRIVATE
        "${CMAKE_CURRENT_SOURCE_DIR}/core/include"
        "${CMAKE_CURRENT_SOURCE_DIR}/core/wasm"
    )
    target_compile_definitions(campus_nav_wasm_objects PRIVATE nav_target_wasm=1)
    nav_apply_strict_cxx_flags(campus_nav_wasm_objects)

    set(_wasm_build_artifact "${CMAKE_CURRENT_BINARY_DIR}/campus_nav.wasm")
    set(_wasm_staged_artifact "${nav_wasm_output_dir}/campus_nav.wasm")

    add_custom_command(
        OUTPUT "${_wasm_build_artifact}"
        COMMAND "${_wasm_ld}"
            ${nav_wasm_linker_extra_flags}
            --no-entry
            --export-dynamic
            --gc-sections
            --strip-debug
            -z
            stack-size=262144
            -O2
            $<TARGET_OBJECTS:campus_nav_wasm_objects>
            -o "${_wasm_build_artifact}"
        DEPENDS $<TARGET_OBJECTS:campus_nav_wasm_objects>
        COMMENT "Linking freestanding WebAssembly module campus_nav.wasm"
        COMMAND_EXPAND_LISTS
        VERBATIM
    )

    add_custom_command(
        OUTPUT "${_wasm_staged_artifact}"
        COMMAND "${CMAKE_COMMAND}" -E make_directory "${nav_wasm_output_dir}"
        COMMAND "${CMAKE_COMMAND}" -E copy_if_different
            "${_wasm_build_artifact}"
            "${_wasm_staged_artifact}"
        DEPENDS "${_wasm_build_artifact}"
        COMMENT "Staging campus_nav.wasm into ${nav_wasm_output_dir}"
        VERBATIM
    )

    add_custom_target(campus_nav_wasm ALL
        DEPENDS "${_wasm_staged_artifact}"
    )
else()
    add_library(campus_nav_core STATIC ${nav_core_sources})
    target_include_directories(campus_nav_core PUBLIC
        "${CMAKE_CURRENT_SOURCE_DIR}/core/include"
    )
    nav_apply_strict_cxx_flags(campus_nav_core)

    add_library(campus_nav_abi STATIC core/wasm/wasm_abi.cpp)
    target_include_directories(campus_nav_abi PUBLIC
        "${CMAKE_CURRENT_SOURCE_DIR}/core/wasm"
    )
    target_link_libraries(campus_nav_abi PUBLIC campus_nav_core)
    nav_apply_strict_cxx_flags(campus_nav_abi)

    if(nav_build_tests)
        enable_testing()

        add_executable(campus_nav_tests core/tests/test_main.cpp)
        target_link_libraries(campus_nav_tests PRIVATE campus_nav_abi)
        target_compile_definitions(campus_nav_tests PRIVATE
            nav_campus_json_path="${CMAKE_CURRENT_SOURCE_DIR}/web/public/assets/campus.json"
        )
        nav_apply_strict_cxx_flags(campus_nav_tests)

        if(nav_enable_sanitizers AND NOT MSVC)
            foreach(_san_target IN ITEMS campus_nav_core campus_nav_abi campus_nav_tests)
                target_compile_options(${_san_target} PRIVATE -fsanitize=address,undefined -fno-omit-frame-pointer)
                target_link_options(${_san_target} PRIVATE -fsanitize=address,undefined)
            endforeach()
        endif()

        add_test(NAME campus_nav_unit_tests COMMAND campus_nav_tests)
    endif()
endif()
