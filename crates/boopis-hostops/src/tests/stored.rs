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

#[tokio::test]
async fn a_key_is_not_new_when_the_run_table_cannot_be_read() {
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
        let mut w = world();
        let path = w.dir.path().join("house/ops.json");
        crate::write_private(&path, damaged.as_bytes()).unwrap();
        let r = w
            .ask(req(
                "room.run",
                Some("k"),
                json!({"room_id": "g-1", "task": "go"}),
            ))
            .await;
        assert_eq!(w.calls(), 0, "{damaged:?}: {r}");
        assert_eq!(code(&r), "hx.host.store_failed", "{damaged:?}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), damaged);
    }
}
