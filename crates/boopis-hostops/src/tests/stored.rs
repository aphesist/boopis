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
