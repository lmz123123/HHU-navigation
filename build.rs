use std::path::Path;

fn main() {
    let files = [
        "core/src/edge_policy.cpp",
        "core/src/dijkstra.cpp",
        "core/src/graph_build.cpp",
        "core/src/name_search.cpp",
        "core/src/planner.cpp",
        "core/src/waypoint_order.cpp",
    ];
    for p in files {
        println!("cargo:rerun-if-changed={p}");
    }
    println!("cargo:rerun-if-changed=core/include");

    let mut b = cc::Build::new();
    b.cpp(true).include("core/include").files(files);
    if b.get_compiler().is_like_msvc() {
        b.flag("/std:c++latest").flag("/W4").flag("/GR-");
    } else {
        b.flag("-std=c++23").flag("-Wall").flag("-Wextra").flag("-fno-rtti");
    }

    let compiler = b.get_compiler();
    let root = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let mut base_args = vec![compiler.path().display().to_string()];
    base_args.extend(compiler.args().iter().map(|a| a.to_string_lossy().into_owned()));
    let entries: Vec<String> = files
        .iter()
        .map(|f| {
            let abs = Path::new(&root).join(f).display().to_string();
            let mut args = base_args.clone();
            args.extend(["-c".into(), abs.clone()]);
            let args_json = args.iter().map(|a| format!("{a:?}")).collect::<Vec<_>>().join(", ");
            format!("  {{\"directory\": {root:?}, \"file\": {abs:?}, \"arguments\": [{args_json}]}}")
        })
        .collect();
    let target_dir = Path::new(&root).join("target");
    let _ = std::fs::create_dir_all(&target_dir);
    let _ = std::fs::write(target_dir.join("compile_commands.json"), format!("[\n{}\n]\n", entries.join(",\n")));

    b.compile("campus_nav_core");
}
