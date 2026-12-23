//! The registry, the build script and the capability file agree, and the bindings are fresh.

use super::*;

/// The commands the build script declares, the capability file allows and the registry exports are one list.
#[test]
fn commands_match_the_capability() {
    let manifest = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let cap: serde_json::Value =
        serde_json::from_slice(&std::fs::read(manifest.join("capabilities/main.json")).unwrap())
            .unwrap();
    let mut allowed: Vec<String> = cap["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|p| {
            p.as_str()?
                .strip_prefix("allow-")
                .map(|c| c.replace('-', "_"))
        })
        .collect();
    allowed.sort();
    let build = std::fs::read_to_string(manifest.join("build.rs")).unwrap();
    let mut declared: Vec<String> = build
        .lines()
        .filter_map(|l| l.trim().strip_prefix('"')?.strip_suffix("\","))
        .map(str::to_owned)
        .collect();
    declared.sort();
    let source = std::fs::read_to_string(manifest.join("src/lib.rs")).unwrap();
    let mut registered: Vec<String> = source
        .lines()
        .filter_map(|l| {
            let l = l.trim().strip_prefix("places::").unwrap_or(l.trim());
            l.strip_prefix("commands_server::")
                .or_else(|| l.strip_prefix("commands::"))
                .or_else(|| l.strip_prefix("providers::service::keys::"))
                .or_else(|| l.strip_prefix("motion::"))?
                .strip_suffix(',')
                .map(str::to_owned)
        })
        .collect();
    registered.sort();
    assert_eq!(allowed, declared, "capability vs build.rs");
    assert_eq!(registered, declared, "registry vs build.rs");
    assert_ne!(allowed.len(), 0, "the capability lists no command");
}

/// CI's staleness check: the checked-in bindings are exactly what the registry generates.
/// `HX_UPDATE_BINDINGS=1 cargo test -p boopis-host bindings` rewrites the file.
#[test]
fn bindings_are_fresh() {
    let path = std::path::Path::new(BINDINGS_PATH);
    let dir = tempfile::tempdir().unwrap();
    let generated = dir.path().join("bindings.ts");
    export_bindings(&generated).unwrap();
    let fresh = std::fs::read_to_string(&generated).unwrap();
    if std::env::var_os("HX_UPDATE_BINDINGS").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, &fresh).unwrap();
    }
    let checked_in = std::fs::read_to_string(path).unwrap_or_default();
    assert!(
        checked_in == fresh,
        "apps/desktop/ui/src/host/bindings.ts is stale: run `HX_UPDATE_BINDINGS=1 cargo test -p boopis-host bindings`"
    );
}
