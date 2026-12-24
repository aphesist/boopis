#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::fs;

use common::write_plugin;
use hx_mods::Error;
use tempfile::tempdir;

#[test]
fn a_bundle_holds_the_plugins_own_sources_and_not_a_dependency_tree() {
    let dir = tempdir().unwrap();
    let entry = "export function register() {}";
    let plugin = write_plugin(
        dir.path(),
        "p",
        "register.js",
        &[
            ("register.js", entry),
            ("node_modules/dep/index.js", "export {}"),
            (".git/hook.js", "export {}"),
            ("src/view.js", "export {}"),
        ],
    );
    let files = hx_mods::Bundle::read(&plugin).unwrap().files;
    let modules: Vec<_> = files.keys().filter(|p| !p.contains("json")).collect();
    assert_eq!(modules, ["register.js", "src/view.js"]);

    for i in 0..512 {
        fs::write(plugin.join(format!("src/m{i}.js")), "export {}").unwrap();
    }
    assert!(matches!(
        hx_mods::Bundle::read(&plugin),
        Err(Error::Read { .. })
    ));
}
