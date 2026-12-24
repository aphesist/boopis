use super::*;

#[tokio::test]
async fn a_key_whose_first_call_never_finished_is_refused_and_does_not_act() {
    let mut w = world();
    crate::runtable::RunTable::at(&w.dir.path().join("house/ops.json"))
        .reserve("k", "room.run", NOW)
        .unwrap();
    let r = w
        .ask(req(
            "room.run",
            Some("k"),
            json!({"room_id": "g-1", "task": "go"}),
        ))
        .await;
    assert_eq!(code(&r), "hx.host.in_progress");
    assert_eq!(w.calls(), 0);
}

#[cfg(unix)]
#[test]
fn a_stored_file_and_its_folder_are_private() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("house/ops.json");
    crate::write_private(&path, b"{}").unwrap();
    let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
    assert_eq!((mode(&path), mode(path.parent().unwrap())), (0o600, 0o700));
}

fn run(key: &str) -> Value {
    req(
        "room.run",
        Some(key),
        json!({"room_id": "g-1", "task": "go"}),
    )
}

fn stops() -> [Value; 2] {
    [
        req("room.stop", Some("s-1"), json!({"room_id": "g-1"})),
        req(
            "session.stop",
            Some("s-2"),
            json!({"bot": "kai", "session_id": "s1"}),
        ),
    ]
}

fn set_aside(w: &World) -> Vec<std::path::PathBuf> {
    let mut found: Vec<_> = std::fs::read_dir(w.dir.path().join("house"))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.to_string_lossy().contains("ops.json.damaged-"))
        .collect();
    found.sort();
    found
}

#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Log {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn a_damaged_run_table_is_kept_aside_and_calls_go_on() {
    let whole = json!({"schema_version": 1, "entries": {
        "k": {"op": "room.run", "at": NOW, "state": "done", "result": {"run_id": "r-1"}},
    }})
    .to_string();
    for damaged in [
        "",
        &whole[..whole.len() - 3],
        "[]",
        r#"{"schema_version": 1}"#,
        r#"{"schema_version": 1, "entries": {"k": {"op": "room.run", "state": "done"}}}"#,
    ] {
        let log = Log::default();
        let sink = log.clone();
        let _guard = tracing::subscriber::set_default(
            tracing_subscriber::fmt()
                .with_ansi(false)
                .with_writer(move || sink.clone())
                .finish(),
        );
        let mut w = world();
        let path = w.dir.path().join("house/ops.json");
        crate::write_private(&path, damaged.as_bytes()).unwrap();
        let first = w.ask(run("k")).await;
        assert_eq!((&first["ok"], w.calls()), (&json!(true), 1), "{damaged:?}");
        let kept = set_aside(&w);
        assert_eq!(kept.len(), 1, "{damaged:?}: {kept:?}");
        assert!(
            kept[0]
                .to_string_lossy()
                .ends_with("ops.json.damaged-20260921T141320.000Z"),
            "{kept:?}"
        );
        assert_eq!(std::fs::read_to_string(&kept[0]).unwrap(), damaged);
        let second = w.ask(run("k2")).await;
        assert_eq!(w.calls(), 2, "{damaged:?}");
        assert_eq!(w.ask(run("k2")).await, second);
        assert_eq!(w.ask(run("k")).await, first);
        assert_eq!(w.calls(), 2, "{damaged:?}: a repeat acted");
        let said = String::from_utf8(log.0.lock().unwrap().clone()).unwrap();
        assert_eq!(said.matches("WARN").count(), 1, "{said}");
        for part in [path.to_str().unwrap(), kept[0].to_str().unwrap()] {
            assert!(said.contains(part), "{said}");
        }
    }
}

#[tokio::test]
async fn a_second_damaged_table_does_not_replace_the_first() {
    let mut w = world();
    let path = w.dir.path().join("house/ops.json");
    for (i, damaged) in ["one", "two"].into_iter().enumerate() {
        crate::write_private(&path, damaged.as_bytes()).unwrap();
        assert_eq!(w.ask(run(&format!("k{i}"))).await["ok"], true);
    }
    std::fs::remove_file(&path).unwrap();
    std::fs::create_dir(&path).unwrap();
    assert_eq!(w.ask(run("k9")).await["ok"], true);
    let kept = set_aside(&w);
    assert_eq!(kept.len(), 3, "{kept:?}");
    assert_eq!(std::fs::read_to_string(&kept[0]).unwrap(), "one");
    assert_eq!(std::fs::read_to_string(&kept[1]).unwrap(), "two");
    assert!(kept[2].is_dir());
}

#[tokio::test]
async fn a_stop_goes_through_when_the_run_table_has_no_folder_to_be_in() {
    let mut w = world();
    std::fs::write(w.dir.path().join("house"), "not a folder").unwrap();
    for (n, stop) in stops().into_iter().enumerate() {
        let r = w.ask(stop).await;
        assert_eq!((&r["ok"], w.calls()), (&json!(true), n + 1), "{r}");
    }
    assert_eq!(code(&w.ask(run("k")).await), "hx.host.store_failed");
    assert_eq!(w.calls(), 2);
}

#[cfg(unix)]
#[tokio::test]
async fn a_stop_goes_through_when_the_run_table_is_damaged_in_a_read_only_folder() {
    use std::os::unix::fs::PermissionsExt;
    let mut w = world();
    let house = w.dir.path().join("house");
    let path = house.join("ops.json");
    crate::write_private(&path, b"damaged").unwrap();
    let mode = |m| std::fs::set_permissions(&house, std::fs::Permissions::from_mode(m)).unwrap();
    mode(0o500);
    if std::fs::write(house.join("probe"), "").is_ok() {
        eprintln!("SKIPPED: this user writes to a read-only folder (root)");
        return;
    }
    for (n, stop) in stops().into_iter().enumerate() {
        let r = w.ask(stop).await;
        assert_eq!((&r["ok"], w.calls()), (&json!(true), n + 1), "{r}");
    }
    let refused = code(&w.ask(run("k")).await).to_owned();
    mode(0o700);
    assert_eq!((refused.as_str(), w.calls()), ("hx.host.store_failed", 2));
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "damaged");
}

#[test]
fn only_the_newest_damaged_tables_are_kept_and_nothing_else_is_removed() {
    use crate::runtable::{MAX_DAMAGED, RunTable, Seen};
    let log = Log::default();
    let sink = log.clone();
    let _guard = tracing::subscriber::set_default(
        tracing_subscriber::fmt()
            .with_ansi(false)
            .with_writer(move || sink.clone())
            .finish(),
    );
    let said = || String::from_utf8(log.0.lock().unwrap().clone()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ops.json");
    let others = [
        "ops.json.damaged-",
        "ops.json.damaged-20200101",
        "ops.json.damaged-20200101T000000.000Z.bak",
        "ops.json.damaged-20200101T000000.000Z-01",
        "ops.json.damaged-20200101T000000.000Z-x",
        "ops.json.damaged-20200101T000000.000Z-1-2",
        "jobs.jsonl.damaged-20200101T000000.000Z",
        "ops.json.bak",
    ];
    for name in others {
        std::fs::write(dir.path().join(name), name).unwrap();
    }
    let folder = dir.path().join("ops.json.damaged-20200101T000000.000Z");
    std::fs::create_dir(&folder).unwrap();
    let table = RunTable::at(&path);
    let damage = |i: usize, now: u64| {
        std::fs::write(&path, format!("damaged {i}")).unwrap();
        assert_eq!(table.seen("k", "room.run", now).unwrap(), Seen::New);
    };
    let kept = || {
        let mut found: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.is_file())
            .map(|p| std::fs::read_to_string(p).unwrap())
            .filter(|text| text.starts_with("damaged "))
            .collect();
        found.sort();
        found
    };
    let newest = |from: usize| -> Vec<String> {
        (from..from + MAX_DAMAGED)
            .map(|i| format!("damaged {i}"))
            .collect()
    };
    for i in 0..MAX_DAMAGED {
        damage(i, NOW + i as u64 / 2);
    }
    assert_eq!(kept(), newest(0));
    assert!(!said().contains("removed_older"), "{}", said());
    damage(MAX_DAMAGED, NOW + 9);
    assert_eq!(kept(), newest(1));
    let line = said().lines().last().unwrap().to_owned();
    assert!(
        line.contains("removed_older") && line.contains("ops.json.damaged-20260921T141320.000Z"),
        "{line}"
    );
    for i in MAX_DAMAGED + 1..9 {
        damage(i, NOW + 9);
    }
    assert_eq!(kept(), newest(9 - MAX_DAMAGED));
    damage(9, NOW - 1);
    assert!(kept().contains(&"damaged 9".to_owned()), "{:?}", kept());
    assert_eq!(kept().len(), MAX_DAMAGED);
    for name in others {
        assert!(dir.path().join(name).is_file(), "{name}");
    }
    assert!(folder.is_dir());
}
