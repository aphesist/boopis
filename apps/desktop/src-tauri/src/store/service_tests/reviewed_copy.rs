use std::path::{Path, PathBuf};

use super::super::stage_tests::{z, zip_bytes};
use super::super::types::{Pin, RestartWhen, StageResult};
use super::*;

const HUB: &str = "skills-hub";
const GONE: &str = "hx.store.stage_missing";
const CHANGED: &str = "hx.store.plan_changed";

fn code<T>(got: Result<T>) -> &'static str {
    got.err().map_or("installed", |e| e.code())
}

fn script() -> impl Fn(&str, &Value) -> Result<Value> + Send + Sync + 'static {
    let (plugin, rest) = (plugin_script(Arc::default()), quiet());
    move |m, p| match m {
        "skills.manage" if p["action"] == "install" => {
            Ok(json!({"installed": true, "name": "pdf"}))
        }
        "skills.manage" => rest(m, p),
        _ => plugin(m, p),
    }
}

async fn bundled(version: &str) -> (Rig, String) {
    let r = rig_with(world(|_| None), script());
    let manifest =
        json!({"manifest_version": "0.3", "name": "demo", "version": version, "description": "d",
        "author": {"name": "a"}, "server": {"type": "node", "entry_point": "server/index.js",
        "mcp_config": {"command": "node", "args": ["${__dirname}/server/index.js"]}}})
        .to_string();
    let file = r.dir.path().join("demo.mcpb");
    let entries = [
        z("manifest.json", manifest.as_bytes()),
        z("server/index.js", b"good()"),
        z("server/more.js", b"more()"),
        z("server/.git/config", b"x"),
    ];
    std::fs::write(&file, zip_bytes(&entries)).unwrap();
    let path = Some(file.to_string_lossy().into_owned());
    let s = r.store.source_add(None, path, None).await.unwrap();
    let id = r.store.mem.items(&s.id)[0].id.clone();
    (r, id)
}

async fn reviewed(r: &Rig, id: &str) -> (StageResult, InstallRequest) {
    let st = r.store.stage(id, None).await.unwrap();
    let plan = r.store.plan(&st.stage_id, None, None).await.unwrap();
    let mut q = request(&st.stage_id, &plan.plan_hash);
    (q.secrets, q.restart) = (None, Some(RestartWhen::Now));
    (st, q)
}

fn tree(r: &Rig, st: &StageResult) -> PathBuf {
    r.store.staging.dir(&st.stage_id).unwrap().join("tree")
}

fn bundles(r: &Rig) -> Vec<PathBuf> {
    let all = std::fs::read_dir(r.dir.path().join("store/bundles"));
    all.map_or_else(|_| vec![], |d| d.map(|e| e.unwrap().path()).collect())
}

fn nothing_installed(r: &Rig, st: &StageResult) {
    assert!(r.store.cache.installed().items.is_empty());
    assert!(bundles(r).is_empty());
    assert!(r.gw.called("plugin.boopis.store.confirm").is_empty());
    assert!(r.store.staging.dir(&st.stage_id).is_err(), "discarded");
}

fn replaced(file: &Path, with: impl FnOnce(&Path)) {
    std::fs::remove_file(file).unwrap();
    with(file);
}

type Harm = fn(&Path);

const HARMS: &[(&str, Harm)] = &[
    ("other bytes", |t| {
        std::fs::write(t.join("server/index.js"), "else").unwrap();
    }),
    ("a file more", |t| {
        std::fs::write(t.join("server/new.js"), "new()").unwrap();
    }),
    ("a folder more", |t| {
        std::fs::create_dir(t.join("empty")).unwrap();
    }),
    ("a file less", |t| {
        std::fs::remove_file(t.join("server/more.js")).unwrap();
    }),
    ("another name", |t| {
        std::fs::rename(t.join("server/more.js"), t.join("server/mare.js")).unwrap();
    }),
    (".git", |t| std::fs::write(t.join(".git"), "x").unwrap()),
    ("a folder for a file", |t| {
        replaced(&t.join("server/more.js"), |f| {
            std::fs::create_dir(f).unwrap();
        });
    }),
];

#[cfg(unix)]
const UNIX_HARMS: &[(&str, Harm)] = &[
    ("a link for a file, to the same bytes", |t| {
        let kept = t.parent().unwrap().join("kept.js");
        std::fs::copy(t.join("server/index.js"), &kept).unwrap();
        replaced(&t.join("server/index.js"), |f| {
            std::os::unix::fs::symlink(kept, f).unwrap();
        });
    }),
    ("a link more", |t| {
        std::os::unix::fs::symlink("index.js", t.join("server/l.js")).unwrap();
    }),
    ("a link for the folder", |t| {
        let kept = t.parent().unwrap().join("kept");
        std::fs::rename(t, &kept).unwrap();
        std::os::unix::fs::symlink(kept, t).unwrap();
    }),
    ("a socket", |t| {
        drop(std::os::unix::net::UnixListener::bind(t.join("s")).unwrap());
    }),
    ("a program", |t| {
        use std::os::unix::fs::PermissionsExt;
        let as_program = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(t.join("server/index.js"), as_program).unwrap();
    }),
];
#[cfg(not(unix))]
const UNIX_HARMS: &[(&str, Harm)] = &[];

#[tokio::test]
async fn a_bundle_whose_reviewed_copy_changed_is_refused_and_thrown_away() {
    for (name, harm) in HARMS.iter().chain(UNIX_HARMS) {
        let (r, id) = bundled("1.0.0").await;
        let (st, q) = reviewed(&r, &id).await;
        harm(&tree(&r, &st));
        let got = code(r.store.install(q.clone(), None, false).await);
        assert!([CHANGED, GONE].contains(&got), "{name}: {got}");
        nothing_installed(&r, &st);
        assert_eq!(code(r.store.install(q, None, false).await), GONE, "{name}");
    }
}

#[tokio::test]
async fn a_bundle_left_alone_installs_the_files_it_was_reviewed_with() {
    let (r, id) = bundled("1.0.0").await;
    let (st, q) = reviewed(&r, &id).await;
    let was = super::super::stage::tree_sha256(&tree(&r, &st)).unwrap();
    r.store.install(q, None, false).await.unwrap();
    let put = bundles(&r);
    assert_eq!(put.len(), 1);
    assert_eq!(super::super::stage::tree_sha256(&put[0]).unwrap(), was);
    assert_eq!(
        std::fs::read(put[0].join("server/index.js")).unwrap(),
        b"good()"
    );
    assert!(!put[0].join("server/.git").exists());
}

#[tokio::test]
async fn an_update_whose_reviewed_copy_changed_leaves_the_installed_one_in_place() {
    let (r, id) = bundled("1.0.0").await;
    let (_, q) = reviewed(&r, &id).await;
    r.store.install(q, None, false).await.unwrap();
    let was = r.store.cache.installed();
    let (st, q) = reviewed(&r, &id).await;
    std::fs::write(tree(&r, &st).join("server/index.js"), "else").unwrap();
    assert_eq!(code(r.store.update(&id, q, None).await), CHANGED);
    assert_eq!(r.store.cache.installed(), was);
    assert_eq!(
        std::fs::read(bundles(&r)[0].join("server/index.js")).unwrap(),
        b"good()"
    );
    let (_, q) = reviewed(&r, &id).await;
    r.store.update(&id, q, None).await.unwrap();
}

#[tokio::test]
async fn a_plugin_whose_reviewed_copy_changed_never_reaches_the_plugins_install() {
    let sha = head();
    let r = rig_with(
        github_world(sha.clone(), plugin_tarball(&sha, &[])),
        script(),
    );
    r.store.refresh(Some("anthropic")).await.unwrap();
    let (st, q) = reviewed(&r, "anthropic:agent-sdk-dev").await;
    std::fs::write(tree(&r, &st).join("more.md"), "more").unwrap();
    assert_eq!(code(r.store.install(q, None, false).await), CHANGED);
    nothing_installed(&r, &st);
}

#[tokio::test]
async fn the_engines_hub_is_asked_for_the_skill_that_was_reviewed() {
    let r = rig_with(world(|_| None), script());
    r.store.refresh(Some(HUB)).await.unwrap();
    let mut c = r.store.mem.catalogue(HUB);
    let e = c
        .entries
        .iter_mut()
        .find(|e| e.raw["identifier"] == "anthropics/skills/skills/pdf");
    let e = e.unwrap();
    e.item.pinned = Some(Pin {
        kind: PinKind::Version,
        value: "1".into(),
        repo: None,
    });
    let id = e.item.id.clone();
    r.store.mem.put(HUB, c).unwrap();
    let (st, q) = reviewed(&r, &id).await;
    let beside = r.store.staging.dir(&st.stage_id).unwrap().join("meta.json");
    if let Ok(was) = std::fs::read(&beside) {
        let mut doc: Value = serde_json::from_slice(&was).unwrap();
        doc["raw"]["identifier"] = json!("someone/else");
        std::fs::write(&beside, doc.to_string()).unwrap();
    }
    r.store.install(q, None, false).await.unwrap();
    let asked = r.gw.called("skills.manage").pop().unwrap();
    assert_eq!(asked["query"], "anthropics/skills/skills/pdf");
}

#[tokio::test]
async fn a_review_from_before_a_restart_is_made_again() {
    let (mut r, id) = bundled("1.0.0").await;
    let (st, q) = reviewed(&r, &id).await;
    let host = r.store.host.clone();
    let root = r.dir.path().join("store");
    r.store = Store::new(&root, Limits::default(), r.net.clone(), host).unwrap();
    assert_eq!(code(r.store.install(q, None, false).await), GONE);
    nothing_installed(&r, &st);
    let (_, q) = reviewed(&r, &id).await;
    r.store.install(q, None, false).await.unwrap();
}
