#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::fs;

use common::{Fixture, Snapshot, create, delete, engine, fixture, never, put, replace, snapshot};
use hx_proto::txn::{ApplyParams, RecoverParams};
use hx_txn::journal::Journal;
use hx_txn::{Error, Faults};

fn setup() -> (Fixture, Snapshot, ApplyParams) {
    let fx = fixture();
    put(&fx.root, "a.txt", "one\ntwo\n", 0o644);
    put(&fx.root, "bin/run.sh", "#!/bin/sh\necho hi\n", 0o755);
    put(&fx.root, "ro/locked.txt", "locked\n", 0o444);
    put(&fx.root, "gone.txt", "bye\n", 0o640);
    #[cfg(unix)]
    std::os::unix::fs::symlink("a.txt", fx.root.join("link")).unwrap();
    let before = snapshot(&fx.root);
    let mut edits = vec![
        replace("a.txt", "two", "TWO"),
        replace("bin/run.sh", "hi", "bye"),
        replace("ro/locked.txt", "locked", "LOCKED"),
        delete("gone.txt"),
        create("new/deep/er/file.txt", "fresh\n"),
        create("top.txt", "top\n"),
    ];
    if cfg!(unix) {
        edits.push(delete("link"));
    }
    let params = fx.apply_params(edits);
    (fx, before, params)
}

fn recover(fx: &Fixture) -> hx_proto::txn::RecoverResult {
    engine()
        .recover(
            &RecoverParams {
                journal_dir: fx.journals.to_string_lossy().into_owned(),
                root: None,
            },
            &never(),
        )
        .unwrap()
}

#[test]
fn a_failure_at_any_step_leaves_the_tree_identical() {
    let mut failed_steps = 0;
    for k in 0..200 {
        let (fx, before, params) = setup();
        match engine().apply_with(&params, &never(), &Faults::fail_at(k)) {
            Ok(_) => {
                assert!(
                    failed_steps > 10,
                    "the loop exercised too few steps ({failed_steps})"
                );
                return;
            }
            Err(e) => {
                assert!(
                    matches!(e, Error::ApplyFailed { .. } | Error::Io { .. }),
                    "step {k}: {e:?}"
                );
                assert_eq!(
                    snapshot(&fx.root),
                    before,
                    "step {k}: the tree must be exactly as before"
                );
                assert!(
                    fx.journal_entries().is_empty(),
                    "step {k}: no journal is left behind"
                );
                failed_steps += 1;
            }
        }
    }
    panic!("apply never succeeded; the step counter is broken");
}

#[test]
fn a_crash_at_any_step_is_recoverable() {
    let mut classes = std::collections::BTreeSet::new();
    for k in 0..200 {
        let (fx, before, params) = setup();
        match engine().apply_with(&params, &never(), &Faults::crash_at(k)) {
            Ok(_) => {
                assert!(k > 10, "the loop exercised too few steps ({k})");
                assert!(
                    classes
                        .is_superset(&["discarded", "restored", "pending"].into_iter().collect()),
                    "{classes:?}"
                );
                return;
            }
            Err(Error::InjectedCrash) => {}
            Err(e) => panic!("step {k}: {e:?}"),
        }
        let r = recover(&fx);
        assert!(r.failed.is_empty() && r.busy.is_empty(), "step {k}: {r:?}");
        if !r.discarded.is_empty() {
            classes.insert("discarded");
        }
        if !r.restored.is_empty() {
            classes.insert("restored");
        }
        for id in &r.pending {
            classes.insert("pending");
            engine().restore(&fx.journal_ref(id), &never()).unwrap();
        }
        assert_eq!(
            snapshot(&fx.root),
            before,
            "step {k}: recovery must give the tree back exactly"
        );
        assert!(
            fx.journal_entries().is_empty(),
            "step {k}: no journal is left"
        );
    }
    panic!("apply never succeeded");
}

#[test]
fn a_failed_restore_keeps_the_journal_and_recover_finishes_it() {
    let mut kept = 0;
    for k in 0..200 {
        let (fx, before, params) = setup();
        let faults = Faults::fail_at(k).fail_restore_at(1);
        match engine().apply_with(&params, &never(), &faults) {
            Ok(_) => {
                assert!(kept > 3);
                return;
            }
            Err(Error::RestoreFailed { id, .. }) => {
                kept += 1;
                assert!(
                    fx.journals.join(&id).exists(),
                    "step {k}: the journal is kept"
                );
                let r = recover(&fx);
                assert_eq!(r.restored, vec![id], "step {k}");
            }
            Err(_) => {}
        }
        assert_eq!(snapshot(&fx.root), before, "step {k}");
        assert!(fx.journal_entries().is_empty(), "step {k}");
    }
    panic!("apply never succeeded");
}

#[test]
fn restore_can_fail_midway_and_be_retried() {
    for j in 0..50 {
        let (fx, before, params) = setup();
        let applied = engine().apply(&params, &never()).unwrap();
        let r = fx.journal_ref(&applied.journal_id);
        match engine().restore_with(&r, &never(), &Faults::none().fail_restore_at(j)) {
            Ok(_) => {
                assert!(j > 3);
                assert_eq!(snapshot(&fx.root), before);
                return;
            }
            Err(Error::RestoreFailed { .. }) => {
                engine().restore(&r, &never()).unwrap();
                assert_eq!(snapshot(&fx.root), before, "restore step {j}");
                assert!(fx.journal_entries().is_empty());
            }
            Err(e) => panic!("{e:?}"),
        }
    }
    panic!("restore never succeeded");
}

#[test]
fn recover_leaves_completed_transactions_pending() {
    let (fx, before, params) = setup();
    let applied = engine().apply(&params, &never()).unwrap();
    let after = snapshot(&fx.root);
    let r = recover(&fx);
    assert_eq!(r.pending, vec![applied.journal_id.clone()]);
    assert!(r.restored.is_empty() && r.discarded.is_empty());
    assert_eq!(
        snapshot(&fx.root),
        after,
        "a completed transaction is not rolled back by recovery"
    );
    engine()
        .restore(&fx.journal_ref(&applied.journal_id), &never())
        .unwrap();
    assert_eq!(snapshot(&fx.root), before);
}

#[test]
fn recover_skips_a_journal_a_live_transaction_holds() {
    let (fx, before, params) = setup();
    let crash = Faults::crash_at(8);
    assert!(matches!(
        engine().apply_with(&params, &never(), &crash),
        Err(Error::InjectedCrash)
    ));
    let id = fx.journal_entries().pop().unwrap();
    let mut live = Journal::open(&fx.journals, &id).unwrap();
    live.lock().unwrap();

    let r = recover(&fx);
    assert_eq!(r.busy, vec![id.clone()]);
    assert_ne!(
        snapshot(&fx.root),
        before,
        "the live transaction's work is untouched"
    );

    drop(live);
    let r = recover(&fx);
    assert_eq!(r.restored, vec![id]);
    assert_eq!(snapshot(&fx.root), before);
}

#[test]
fn recover_deletes_half_written_and_half_deleted_journals() {
    let (fx, before, params) = setup();
    assert!(matches!(
        engine().apply_with(&params, &never(), &Faults::crash_at(1)),
        Err(Error::InjectedCrash)
    ));
    fs::create_dir_all(fx.journals.join(".trash-leftover/x")).unwrap();
    let r = recover(&fx);
    assert_eq!(r.discarded.len(), 1);
    assert!(fx.journal_entries().is_empty());
    assert_eq!(snapshot(&fx.root), before);
}

#[test]
fn a_corrupt_journal_is_reported_and_kept_and_changes_nothing() {
    let (fx, _, params) = setup();
    assert!(matches!(
        engine().apply_with(&params, &never(), &Faults::crash_at(8)),
        Err(Error::InjectedCrash)
    ));
    let id = fx.journal_entries().pop().unwrap();
    let during = snapshot(&fx.root);
    let data = fx.journals.join(&id).join("data.bin");
    let mut bytes = fs::read(&data).unwrap();
    bytes[0] ^= 0xff;
    fs::write(&data, bytes).unwrap();

    let r = recover(&fx);
    assert_eq!(r.failed.len(), 1);
    assert_eq!(r.failed[0].code, "hx.txn.journal_corrupt");
    assert_eq!(
        snapshot(&fx.root),
        during,
        "a corrupt journal is verified before anything is touched"
    );
    assert!(fx.journals.join(&id).exists(), "kept for inspection");
    assert!(matches!(
        engine().restore(&fx.journal_ref(&id), &never()),
        Err(Error::JournalCorrupt { .. })
    ));
}

#[test]
fn discard_refuses_an_unfinished_transaction() {
    let (fx, _, params) = setup();
    assert!(matches!(
        engine().apply_with(&params, &never(), &Faults::crash_at(8)),
        Err(Error::InjectedCrash)
    ));
    let id = fx.journal_entries().pop().unwrap();
    assert!(matches!(
        engine().discard(&fx.journal_ref(&id), &never()),
        Err(Error::InvalidState { .. })
    ));
}

#[test]
fn restoring_while_the_transaction_is_live_is_refused() {
    let (fx, _, params) = setup();
    assert!(matches!(
        engine().apply_with(&params, &never(), &Faults::crash_at(8)),
        Err(Error::InjectedCrash)
    ));
    let id = fx.journal_entries().pop().unwrap();
    let mut live = Journal::open(&fx.journals, &id).unwrap();
    live.lock().unwrap();
    assert!(matches!(
        engine().restore(&fx.journal_ref(&id), &never()),
        Err(Error::JournalBusy(_))
    ));
}

#[test]
fn a_restore_leaves_a_created_directory_that_holds_a_file_of_someone_else() {
    let (fx, _, params) = setup();
    let applied = engine().apply(&params, &never()).unwrap();
    put(&fx.root, "new/deep/theirs.txt", "theirs\n", 0o644);
    engine()
        .restore(&fx.journal_ref(&applied.journal_id), &never())
        .unwrap();
    assert!(!fx.root.join("new/deep/er").exists());
    assert_eq!(
        fs::read_to_string(fx.root.join("new/deep/theirs.txt")).unwrap(),
        "theirs\n"
    );
}

#[test]
fn a_restored_journal_that_was_not_deleted_is_never_restored_again() {
    let (fx, _, params) = setup();
    let applied = engine().apply(&params, &never()).unwrap();
    let journal = Journal::open(&fx.journals, &applied.journal_id).unwrap();
    journal.set_state(hx_txn::journal::State::Restored).unwrap();
    drop(journal);
    put(&fx.root, "a.txt", "later work\n", 0o644);
    let later = snapshot(&fx.root);

    let r = recover(&fx);
    assert_eq!(r.discarded, vec![applied.journal_id]);
    assert_eq!(snapshot(&fx.root), later);
    assert!(fx.journal_entries().is_empty());
}

#[test]
fn a_restore_removes_the_temp_files_a_killed_transaction_left() {
    let (fx, before, params) = setup();
    assert!(matches!(
        engine().apply_with(&params, &never(), &Faults::crash_at(8)),
        Err(Error::InjectedCrash)
    ));
    let id = fx.journal_entries().pop().unwrap();
    let journal = Journal::open(&fx.journals, &id).unwrap();
    let at = journal
        .manifest()
        .entries
        .iter()
        .position(|e| e.path == "a.txt")
        .unwrap();
    drop(journal);
    let tmp = hx_txn::restore::apply_tmp_name(&id, at);
    put(&fx.root, &tmp, "half", 0o600);
    recover(&fx);
    assert_eq!(snapshot(&fx.root), before);
}

#[test]
fn a_transaction_waits_for_the_workspace_lock_and_then_says_busy() {
    let fx = fixture();
    put(&fx.root, "a.txt", "one\n", 0o644);
    let edit = |old: &str, new: &str| fx.apply_params(vec![replace("a.txt", old, new)]);
    engine().apply(&edit("one", "two"), &never()).unwrap();
    let held = workspace_lock(&fx.journals);
    held.try_lock().unwrap();
    let hurried = hx_txn::Engine::with_limits(hx_txn::Limits {
        lock_timeout: std::time::Duration::from_millis(50),
        ..hx_txn::Limits::default()
    });
    assert!(matches!(
        hurried.apply(&edit("two", "three"), &never()),
        Err(Error::WorkspaceBusy)
    ));
    assert_eq!(fs::read_to_string(fx.root.join("a.txt")).unwrap(), "two\n");
    drop(held);
    hurried.apply(&edit("two", "three"), &never()).unwrap();
}

fn workspace_lock(journals: &std::path::Path) -> fs::File {
    let path = fs::read_dir(journals)
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .find(|p| {
            p.file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with(".workspace-")
        })
        .unwrap();
    fs::OpenOptions::new().write(true).open(path).unwrap()
}

#[test]
fn an_apply_holds_the_workspace_lock_at_every_step() {
    for k in 0..200 {
        let (fx, _, params) = setup();
        let (tell, seen) = std::sync::mpsc::channel();
        let tell = std::sync::Mutex::new(tell);
        let journals = fx.journals.clone();
        let faults = Faults::none().interfere_at(k, move || {
            let free = workspace_lock(&journals).try_lock().is_ok();
            tell.lock().unwrap().send(free).unwrap();
        });
        engine().apply_with(&params, &never(), &faults).unwrap();
        if k == faults.steps() {
            assert!(k > 10, "only {k} steps");
            workspace_lock(&fx.journals).try_lock().unwrap();
            return;
        }
        assert!(!seen.recv().unwrap(), "step {k}: the lock was free");
    }
    panic!("apply never ran out of steps");
}

#[test]
fn a_restore_holds_the_workspace_lock_until_it_has_recorded_the_end() {
    if !(0..20).any(|_| a_restore_was_seen_holding_the_lock()) {
        eprintln!("SKIPPED: every restore was over before it was looked at");
    }
}

fn a_restore_was_seen_holding_the_lock() -> bool {
    let fx = fixture();
    let edits = (0..100)
        .map(|i| create(&format!("d/{i}.txt"), "new\n"))
        .collect();
    let id = engine()
        .apply(&fx.apply_params(edits), &never())
        .unwrap()
        .journal_id;
    let journal = Journal::open(&fx.journals, &id).unwrap();
    let restoring = || {
        journal
            .state()
            .is_ok_and(|s| s == hx_txn::journal::State::Restoring)
    };
    let mut looked = false;
    std::thread::scope(|s| {
        let restore = s.spawn(|| engine().restore(&fx.journal_ref(&id), &never()).unwrap());
        while !restore.is_finished() {
            if restoring() {
                let lock = workspace_lock(&fx.journals);
                let free = lock.try_lock().is_ok();
                assert!(!(free && restoring()), "the lock was free mid-restore");
                looked = true;
            }
        }
    });
    looked
}
