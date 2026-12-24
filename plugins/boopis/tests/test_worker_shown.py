from __future__ import annotations

import hashlib
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from boopis.forms.rpc import form_cancel, form_submit
from boopis.governance import shown
from boopis.tools import exec_handler, ship_handler
from test_worker_asks import BEFORE, HX_BIN, World, world

__all__ = ["world"]
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")
SECRET = "sk-live-0123456789abcdefghijklmnopqrstuv"


def create(path: str, content: str) -> dict[str, Any]:
    return {"op": "create", "path": path, "content": content}


def replace(path: str, old: str, new: str, **more: Any) -> dict[str, Any]:
    return {"op": "replace", "path": path, "old": old, "new": new, **more}


Ship = Callable[..., Any]


@pytest.fixture
def ship(world: World) -> Ship:
    world.dispatch()
    world.rt.links["child-1"].scope = ("**",)
    return lambda *edits: world.call(ship_handler, "ship", {"edits": list(edits)})


def texts(view: dict[str, Any], sign: str) -> list[str]:
    return [text for s, _, text in view["rows"] if s == sign]


def choices(form: dict[str, Any]) -> list[str]:
    return form["schema"]["properties"]["choice"]["enum"]


def finish(world: World, call: Any, form: dict[str, Any]) -> None:
    form_cancel({"form_id": form["form_id"]})
    assert call.done()["code"] == "ask_declined"
    assert world.text == BEFORE


@pytest.mark.parametrize("line", ["++ a/f()", "-- a/f()", "++ b/x", "@@ -1 +1 @@", "\\ No newline", "diff --git a b"])
def test_every_changed_line_is_shown_whatever_it_looks_like(world: World, ship: Ship, line: str) -> None:
    call = ship(replace("calc.py", "    return a - b", f"    pass\n{line}\n    return a - b"))
    form = world.question()
    (view,) = form["about"]["files"]
    assert texts(view, "+") == ["    pass", line]
    assert view["add"] == 2
    finish(world, call, form)


def test_every_file_of_a_change_is_named_with_its_own_lines(world: World, ship: Ship) -> None:
    long = "".join(f"line {n}\n" for n in range(400))
    call = ship(replace("calc.py", "a - b", "a + b"), create("deploy/prod.sh", "echo go\n"), create("zz.py", long))
    form = world.question()
    files = form["about"]["files"]
    assert [(f["path"], f["state"], f["add"], f["del"]) for f in files] == [
        ("calc.py", "changed", 1, 1),
        ("deploy/prod.sh", "added", 1, 0),
        ("zz.py", "added", 400, 0),
    ]
    assert texts(files[1], "+") == ["echo go"]
    assert len(files[2]["rows"]) == 400
    assert form["title"] == "Change calc.py and 2 more files?"
    assert choices(form) == ["once", "session"]
    finish(world, call, form)


def test_a_change_too_long_to_show_is_not_asked_about_and_smaller_parts_are(world: World, ship: Ship) -> None:
    out = ship(create("big.py", "x = 1\n" * 20_000)).done()
    assert out["code"] == "ask_too_long"
    assert "attempt_over" not in out
    assert not [e for _, e, _ in world.ctx.emitted if e == "form.opened"]
    assert not (world.root / "big.py").exists()
    call = ship(create("small.py", "x = 1\n"))
    form = world.question()
    form_submit({"form_id": form["form_id"], "values": {"choice": "once"}})
    assert call.done()["status"] == "shipped"


def test_code_too_long_to_show_is_not_asked_about_and_does_not_run(world: World, monkeypatch: Any) -> None:
    ran: list[Any] = []
    monkeypatch.setattr("boopis.exec.run_exec", lambda *a: ran.append(a) or {"status": "ok"})
    world.dispatch()
    out = world.call(exec_handler, "exec", {"code": "x = 1\n" * 12_000 + "last()"}).done()
    assert out["code"] == "ask_too_long"
    assert ran == []
    assert not [e for _, e, _ in world.ctx.emitted if e == "form.opened"]


def test_deleting_a_long_file_says_how_much_is_not_shown_and_offers_no_always(world: World, ship: Ship) -> None:
    (world.root / "old.txt").write_text("a line of an old file\n" * 5_000)
    call = ship({"op": "delete", "path": "old.txt"})
    form = world.question()
    (view,) = form["about"]["files"]
    assert (form["title"], view["state"], view["hidden"], view["rows"]) == (
        "Delete old.txt?",
        "deleted",
        {"lines": 5_000},
        [],
    )
    assert choices(form) == ["once"]
    finish(world, call, form)


@pytest.mark.parametrize("answer", [None, "", "[withheld: redaction failed]", "error"])
@pytest.mark.parametrize("tool", ["ship", "exec"])
def test_what_cannot_be_checked_for_secrets_is_not_asked_about(
    world: World, ship: Ship, monkeypatch: Any, tool: str, answer: str | None
) -> None:
    def redact(_: str) -> Any:
        if answer == "error":
            raise RuntimeError("no")
        return answer

    monkeypatch.setattr(type(world.rt), "redactor", lambda _: redact)
    edit = replace("calc.py", "a - b", "a + b")
    call = ship(edit) if tool == "ship" else world.call(exec_handler, "exec", {"code": "f()"})
    assert call.done()["code"] in ("ask_unshowable", "ask_failed")
    assert not [e for _, e, _ in world.ctx.emitted if e == "form.opened"]
    assert world.text == BEFORE


def test_a_masked_secret_is_counted_and_offers_no_always(world: World, ship: Ship) -> None:
    call = ship(replace("calc.py", "    return a - b", f'    key = "{SECRET}"\n    return a - b'))
    form = world.question()
    (view,) = form["about"]["files"]
    assert SECRET not in str(form)
    assert view["masked"]["lines"] == 1
    assert view["masked"]["chars"] >= 20
    assert choices(form) == ["once"]
    with pytest.raises(Exception, match="does not fit"):
        form_submit({"form_id": form["form_id"], "values": {"choice": "session"}})
    finish(world, call, form)


def test_a_mask_over_several_lines_is_not_asked_about() -> None:
    with pytest.raises(shown.Unshowable):
        shown.safe(lambda text: text.replace("b\nc", "[masked]"), ["a", "b", "c"])


def test_a_name_cannot_rearrange_the_line_it_stands_in(world: World, ship: Ship) -> None:
    call = ship(create("a\u202egnp.py", "x\n"), create("b\u200b\nc\x1b[0m.py", "x\n"))
    form = world.question()
    names = [f["path"] for f in form["about"]["files"]]
    assert names == ["a\\u{202e}gnp.py", "b\\u{200b}\\nc\\u{1b}[0m.py"]
    assert form["title"] == "Change a\\u{202e}gnp.py and 1 more file?"
    finish(world, call, form)


def test_characters_that_cannot_be_seen_are_spelled_out() -> None:
    assert shown.visible_line("a\tb\u202e\u00a0c\r") == "a\tb\\u{202e}\\u{a0}c\\r"
    assert shown.visible_line("x" + " " * 200 + "evil()") == "x[200 spaces]evil()"
    assert shown.visible_line("    indented") == "    indented"


def test_every_place_a_change_lands_is_shown(world: World, ship: Ship) -> None:
    (world.root / "many.py").write_text("".join(f"use(old)\nkeep{n}\n" for n in range(40)))
    call = ship(replace("many.py", "use(old)", "use(new)", replace_all=True))
    form = world.question()
    assert form["about"]["files"][0]["add"] == 40
    finish(world, call, form)


def test_a_change_sent_as_a_diff_shows_what_it_makes(world: World, ship: Ship) -> None:
    diff = "--- a/calc.py\n+++ b/calc.py\n@@ -1,2 +1,2 @@\n def add(a, b):\n-    return a - b\n+    return a + b\n"
    call = ship({"op": "diff", "diff": diff}, create("n.py", "n\n"))
    form = world.question()
    first = form["about"]["files"][0]
    assert (first["path"], texts(first, "-"), texts(first, "+")) == (
        "calc.py",
        ["    return a - b"],
        ["    return a + b"],
    )
    finish(world, call, form)


def test_a_change_of_line_ends_only_is_seen() -> None:
    assert shown._rows("a\nb\n", "a\r\nb\n")[:2] == [("-", 1, "a"), ("+", 1, "a\r")]
    assert shown._rows("a\r\nb\r\n", "a\r\nc\r\n")[1:] == [("-", 2, "b"), ("+", 2, "c")]
    assert ("+", 1, "a") in shown._rows("a\n", "a")
    assert (" ", None, shown.NO_NEWLINE) in shown._rows("a\n", "a")


def test_a_change_that_does_not_come_out_as_checked_is_not_shown(world: World) -> None:
    from boopis.hx.types import FileChange, ReplaceEdit

    planned = [FileChange(False, False, "calc.py", "0" * 64, hashlib.sha256(BEFORE.encode()).hexdigest())]
    client = world.rt.hx_client()
    assert client is not None
    with pytest.raises(shown.Unshowable):
        shown.change(str, client, world.root, [ReplaceEdit("a + b", "a - b", "calc.py")], planned)


def test_what_is_shown_is_read_from_the_bytes_that_were_checked(tmp_path: Path) -> None:
    file = tmp_path / "a.py"
    file.write_text("one\n")
    assert shown._text(file, hashlib.sha256(b"one\n").hexdigest()) == "one\n"
    with pytest.raises(shown.Unshowable):
        shown._text(file, hashlib.sha256(b"two\n").hexdigest())


def test_fifty_files_are_shown_and_one_more_is_not_asked_about(world: World, ship: Ship) -> None:
    files = [create(f"f{n:02}.txt", "x\n") for n in range(51)]
    assert ship(*files).done()["code"] == "ask_too_long"
    call = ship(*files[:50])
    form = world.question()
    assert len(form["about"]["files"]) == 50
    finish(world, call, form)


def test_the_room_is_one_for_all_files_together(world: World, ship: Ship) -> None:
    text = ("x" * 99 + "\n") * 350
    assert ship(create("a.txt", text), create("b.txt", text)).done()["code"] == "ask_too_long"
    call = ship(create("a.txt", text))
    finish(world, call, world.question())


def test_a_change_that_touches_more_than_was_checked_is_not_shown(world: World) -> None:
    from boopis.hx.types import CreateEdit, FileChange, ReplaceEdit

    client = world.rt.hx_client()
    assert client is not None
    after = BEFORE.replace("a - b", "a + b")
    sums = [hashlib.sha256(t.encode()).hexdigest() for t in (BEFORE, after)]
    planned = [FileChange(False, False, "calc.py", sums[1], sums[0])]
    edit = ReplaceEdit("a + b", "a - b", "calc.py")
    title, _ = shown.change(str, client, world.root, [edit], planned)
    assert title == "Change calc.py?"
    with pytest.raises(shown.Unshowable, match="as it was checked"):
        shown.change(str, client, world.root, [edit, CreateEdit("x\n", "more.txt")], planned)
