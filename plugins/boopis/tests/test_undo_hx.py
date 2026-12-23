from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from boopis import rpc
from boopis.ship import finish, run_ship
from boopis.ship.checkpoint import CheckpointError
from test_rewind_hx import SID, Make, _clean_hx, git, make, rewind, ship, tree, workspace

__all__ = ["_clean_hx", "make", "workspace"]

HX_BIN = os.environ.get("HX_BIN", "")
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")

NO_IDENTITY = "[user]\n\tuseConfigOnly = true\n"
ONE = {"op": "replace", "path": "a.txt", "old": "zero", "new": "one"}
TWO = {"op": "replace", "path": "a.txt", "old": "one", "new": "two"}


def config(root: Path, text: str) -> None:
    (root.parent / "home" / ".gitconfig").write_text(text)


def listed(sid: str = SID) -> dict[str, Any]:
    return rpc.handlers()["checkpoint.list"]({"session_id": sid, "chain": True})


def diff(sid: str = SID, **params: Any) -> dict[str, Any]:
    return rpc.handlers()["checkpoint.diff"]({"session_id": sid, **params})


def undone(root: Path, before: dict[str, tuple[bytes, int]], ship_id: str | None = None) -> None:
    out = rewind(ship_id=ship_id)
    assert out["status"] == "rewound", out
    assert tree(root) == before


def porcelain(root: Path) -> str:
    return git(root, "-c", "filter.big.clean=", "-c", "filter.big.required=false", "status", "--porcelain")


def hooks(root: Path) -> None:
    for name in ("pre-commit", "commit-msg", "prepare-commit-msg", "reference-transaction", "post-commit"):
        path = root / ".git" / "hooks" / name
        path.parent.mkdir(exist_ok=True)
        path.write_text("#!/bin/sh\nexit 1\n")
        path.chmod(0o755)


def merging(root: Path) -> None:
    git(root, "checkout", "-q", "-b", "side")
    (root / "run.sh").write_text("echo side\n")
    git(root, "commit", "-qam", "side")
    git(root, "checkout", "-q", "-")
    (root / "run.sh").write_text("echo main\n")
    git(root, "commit", "-qam", "main")
    assert subprocess.run(["git", "merge", "-q", "side"], cwd=root, capture_output=True).returncode != 0


def rebasing(root: Path) -> None:
    git(root, "checkout", "-q", "-b", "side")
    (root / "run.sh").write_text("echo side\n")
    git(root, "commit", "-qam", "side")
    git(root, "checkout", "-q", "-")
    (root / "run.sh").write_text("echo main\n")
    git(root, "commit", "-qam", "main")
    git(root, "checkout", "-q", "side")
    assert subprocess.run(["git", "rebase", "-q", "-"], cwd=root, capture_output=True).returncode != 0


def unborn(root: Path) -> None:
    shutil.rmtree(root / ".git")
    git(root, "init", "-q")


def sha256_repo(root: Path) -> None:
    shutil.rmtree(root / ".git")
    git(root, "init", "-q", "--object-format=sha256")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "init")


def failing_filter(root: Path) -> None:
    (root / ".gitattributes").write_text("*.txt filter=big\n")
    git(root, "config", "filter.big.clean", "false")
    git(root, "config", "filter.big.required", "true")


GIT_SETUPS = {
    "no identity": lambda root: config(root, ""),
    "an identity that must be set": lambda root: config(root, NO_IDENTITY),
    "signing that asks for a key": lambda root: config(
        root, "[commit]\n\tgpgSign = true\n[gpg]\n\tprogram = false\n[user]\n\tsigningKey = none\n"
    ),
    "a reflog for every ref": lambda root: config(root, NO_IDENTITY + "[core]\n\tlogAllRefUpdates = always\n"),
    "another diff prefix and quoting": lambda root: config(
        root, "[diff]\n\tnoprefix = true\n\tmnemonicPrefix = true\n"
    ),
    "a split index": lambda root: config(root, "[core]\n\tsplitIndex = true\n"),
    "hooks that refuse": hooks,
    "a merge in progress": merging,
    "a rebase in progress": rebasing,
    "no commit yet": unborn,
    "sha256 objects": sha256_repo,
    "a filter whose program fails": failing_filter,
}


@pytest.mark.parametrize("setup", GIT_SETUPS)
def test_undo_does_not_depend_on_how_git_is_set_up(make: Make, workspace: Path, setup: str) -> None:
    rt, state, ctx = make()
    GIT_SETUPS[setup](workspace)
    before = tree(workspace)
    settings = {p: p.read_bytes() for p in (workspace.parent / "home" / ".gitconfig", workspace / ".git" / "config")}
    refs = git(workspace, "for-each-ref", "refs/heads", "refs/tags")
    status = porcelain(workspace)
    s1 = ship(rt, state, ONE, {"op": "delete", "path": "b.bin"}, {"op": "create", "path": "new.txt", "content": "n\n"})
    after = tree(workspace)
    assert [c["ship_id"] for c in listed()["checkpoints"]] == [s1]
    assert {f["path"]: (f["add"], f["del"]) for f in diff()["files"]} == {
        "a.txt": (1, 1),
        "b.bin": (0, 0),
        "new.txt": (1, 0),
    }
    undone(workspace, before)
    assert porcelain(workspace) == status
    undone(workspace, after, s1)
    assert {p: p.read_bytes() for p in settings} == settings
    assert git(workspace, "for-each-ref", "refs/heads", "refs/tags") == refs


def test_undo_keeps_what_the_person_had_not_committed(make: Make, workspace: Path) -> None:
    rt, state, _ = make()
    (workspace / "a.txt").write_text("zero\nmy own line\n")
    (workspace / "draft.txt").write_text("never added to git\n")
    before = tree(workspace)
    ship(rt, state, ONE, {"op": "replace", "path": "draft.txt", "old": "never", "new": "not"})
    undone(workspace, before)


def test_undo_keeps_what_the_person_wrote_between_two_changes(make: Make, workspace: Path) -> None:
    rt, state, _ = make()
    s1 = ship(rt, state, ONE)
    (workspace / "a.txt").write_text("one\nmy own line\n")
    before = tree(workspace)
    ship(rt, state, TWO)
    undone(workspace, before, s1)


def test_undo_keeps_uncommitted_work_in_a_file_a_later_change_touched(make: Make, workspace: Path) -> None:
    rt, state, _ = make()
    (workspace / "run.sh").write_text("echo one\n# mine\n")
    s1 = ship(rt, state, ONE)
    before = tree(workspace)
    ship(rt, state, TWO)
    ship(rt, state, {"op": "replace", "path": "run.sh", "old": "one", "new": "two"})
    undone(workspace, before, s1)


def test_two_changes_go_back_to_the_first_and_forward_again(make: Make, workspace: Path) -> None:
    rt, state, _ = make()
    start = tree(workspace)
    s1 = ship(rt, state, ONE)
    first = tree(workspace)
    s2 = ship(
        rt, state, TWO, {"op": "create", "path": "dir/new.txt", "content": "n\n"}, {"op": "delete", "path": "run.sh"}
    )
    second = tree(workspace)
    undone(workspace, first, s1)
    undone(workspace, second, s2)
    undone(workspace, start)
    undone(workspace, second, s2)


@pytest.mark.parametrize(
    "name",
    ['a "quoted" name.txt', "tab\there.txt", "line\nbreak.txt", "é ü.txt", ":(top)x.txt", "a b/c b/d.txt", " lead.txt"],
)
def test_a_path_with_odd_characters_is_kept_shown_and_undone(make: Make, workspace: Path, name: str) -> None:
    rt, state, _ = make()
    (workspace / name).parent.mkdir(parents=True, exist_ok=True)
    (workspace / name).write_text("zero\n")
    before = tree(workspace)
    ship(rt, state, {"op": "replace", "path": name, "old": "zero", "new": "one"})
    assert [f["path"] for f in diff()["files"]] == [name]
    undone(workspace, before)


@pytest.mark.parametrize("folder", ["proj ", "é proj", "sub/deep"])
def test_a_session_in_an_oddly_named_folder_or_below_the_repository(make: Make, workspace: Path, folder: str) -> None:
    rt, state, _ = make()
    inner = workspace / folder
    inner.mkdir(parents=True)
    (inner / "a.txt").write_text("zero\n")
    state.cwd = str(inner)
    before = tree(workspace)
    ship(rt, state, ONE)
    undone(workspace, before)


def test_a_file_the_person_edited_while_the_gate_ran_is_not_taken_for_the_session_s(
    make: Make, workspace: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    rt, state, ctx = make()
    real = finish._gate_andrecord

    def slow(*a: Any) -> Any:
        run = real(*a)
        (workspace / "a.txt").write_text("one\nmine\n")
        return run

    monkeypatch.setattr(finish, "_gate_andrecord", slow)
    ship(rt, state, ONE)
    assert listed()["checkpoints"] == []
    assert sent(ctx)[-1]["unsaved"] == "A file changed while the checkpoint was made."
    assert rewind(ship_id=None)["status"] == "refused"
    assert (workspace / "a.txt").read_text() == "one\nmine\n"


def sent(ctx: Any) -> list[dict[str, Any]]:
    return [p for _, event, p in ctx.emitted if event == "ship.completed"]


def broken(*_a: Any, **_k: Any) -> Any:
    raise CheckpointError("update-ref failed")


def test_a_change_without_a_checkpoint_is_said_and_never_offered_as_undo(
    make: Make, workspace: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    rt, state, ctx = make()
    monkeypatch.setattr(finish, "commit_checkpoint", broken)
    lost = ship(rt, state, ONE)
    assert sent(ctx)[-1]["checkpoint"] is None
    assert sent(ctx)[-1]["unsaved"] == "git could not save a checkpoint."
    found = listed()
    assert found["checkpoints"] == [] and [(u["ship_id"], u["files"]) for u in found["unsaved"]] == [(lost, ["a.txt"])]
    assert diff() == {"files": [], "truncated": False, "unsaved": ["a.txt"]}
    out = rewind(ship_id=None, dry_run=True)
    assert (out["status"], out["why"]) == ("refused", "This session changed a.txt without a checkpoint.")


def test_an_undo_across_a_change_without_a_checkpoint_says_what_stays(
    make: Make, workspace: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    rt, state, ctx = make()
    s1 = ship(rt, state, ONE)
    with monkeypatch.context() as patch:
        patch.setattr(finish, "commit_checkpoint", broken)
        ship(rt, state, {"op": "replace", "path": "run.sh", "old": "one", "new": "lost"})
    out = rewind(ship_id=None)
    assert out["status"] == "refused" and "run.sh without a checkpoint" in out["why"]
    assert rewind(ship_id=s1)["why"] == "This session changed run.sh without a checkpoint."
    ship(rt, state, TWO)
    assert sent(ctx)[-1]["checkpoint"] is not None
    out = rewind(ship_id=None)
    assert out["status"] == "rewound" and out["unsaved"] == ["run.sh"]
    assert (workspace / "a.txt").read_text() == "zero\n" and (workspace / "run.sh").read_text() == "echo lost\n"


def test_a_folder_that_is_not_a_repository_says_so(make: Make, workspace: Path) -> None:
    rt, state, ctx = make()
    shutil.rmtree(workspace / ".git")
    ship(rt, state, ONE)
    assert sent(ctx)[-1]["unsaved"] == "This folder is not a git repository."
    assert rpc.handlers()["describe"]({"session_id": SID})["session"]["rewind"] == {
        "ok": False,
        "why": "This folder is not a git repository.",
    }


def test_a_change_an_older_checkpoint_did_not_keep_is_not_overwritten(
    make: Make, workspace: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from boopis.ship import run as run_mod

    rt, state, _ = make()
    monkeypatch.setattr(run_mod, "keep_originals", lambda *a: None)
    (workspace / "a.txt").write_text("zero\nmine\n")
    ship(rt, state, ONE)
    after = tree(workspace)
    out = rewind(ship_id=None)
    assert out["status"] == "refused" and "did not keep" in out["why"]
    assert tree(workspace) == after


def test_a_ship_that_wrote_nothing_says_why(make: Make, workspace: Path) -> None:
    rt, state, ctx = make()
    before = tree(workspace)
    out = run_ship(rt, state, {"edits": [{"op": "replace", "path": "a.txt", "old": "absent", "new": "x"}]})
    assert out["status"] == "aborted_before_write"
    run_ship(rt, state, {"edits": [{"op": "create", "path": "../out.txt", "content": "x"}]})
    run_ship(rt, state, {"edits": []})
    said = [(p["status"], p["reason"], p["files"], p["failures"]) for p in sent(ctx)]
    assert said == [
        (
            "aborted_before_write",
            "aborted_before_write",
            [{"path": "a.txt"}],
            [{"path": "a.txt", "kind": "no_match"}],
        ),
        (
            "aborted_before_write",
            "aborted_before_write",
            [{"path": "../out.txt"}],
            [{"path": "../out.txt", "kind": "path_unsafe"}],
        ),
        ("aborted_before_write", "invalid", [], []),
    ]
    run_ship(rt, state, {"edits": [{"op": "create", "path": ".env", "content": "x"}]})
    last = sent(ctx)[-1]
    assert (last["status"], last["reason"], last["files"]) == ("refused", "hx.txn.protected_path", [{"path": ".env"}])
    assert tree(workspace) == before and not (workspace.parent / "out.txt").exists()
    assert listed() == {"checkpoints": [], "unsaved": []}


def test_undo_works_after_a_relaunch_before_anything_is_said(make: Make, workspace: Path) -> None:
    rt, state, _ = make()
    before = tree(workspace)
    ship(rt, state, ONE)
    after = tree(workspace)
    make("another")
    from boopis.hooks import runtime

    assert runtime().state(SID).cwd == ""
    assert rpc.handlers()["describe"]({"session_id": SID})["session"]["rewind"] == {"ok": True}
    (workspace / ".hermes").mkdir()
    (workspace / ".hermes" / "boopis.yaml").write_text("gate:\n  command: 'true'\n")
    assert "boopis.yaml changed" in rewind(ship_id=None)["why"]
    shutil.rmtree(workspace / ".hermes")
    assert tree(workspace) == after
    undone(workspace, before)
