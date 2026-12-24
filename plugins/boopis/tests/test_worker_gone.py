from __future__ import annotations

import json
import shutil
import socketserver
import tempfile
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from boopis import turns
from boopis.forms.rpc import form_cancel, form_submit
from boopis.governance import consent
from boopis.hostsecrets import channel
from boopis.rpc import worker_stop
from boopis.tools import exec_handler
from test_worker_asks import AFTER, BEFORE, HX_BIN, SID, World, world

__all__ = ["world"]
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")


class App:
    def __init__(self, folder: Path) -> None:
        self.slow = 0.0
        self.code, self.folder, self.asked = "", folder, list[dict[str, Any]]()
        app = self

        class Answer(socketserver.StreamRequestHandler):
            def handle(self) -> None:
                app.asked.append(json.loads(self.rfile.readline()))
                time.sleep(app.slow)
                reply = {"v": 1, "protocol": channel.PROTOCOL, "ok": not app.code} | (
                    {"code": app.code} if app.code else {}
                )
                self.wfile.write(json.dumps(reply).encode() + b"\n")

        self.server = socketserver.ThreadingUnixStreamServer(str(folder / "host.sock"), Answer)
        threading.Thread(target=self.server.serve_forever, args=(0.02,), daemon=True).start()

    def quit(self) -> None:
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def app(monkeypatch: pytest.MonkeyPatch) -> Iterator[App]:
    folder = Path(tempfile.mkdtemp(prefix="bg-"))
    app = App(folder)
    monkeypatch.setattr(channel, "_captured", channel.Credentials(str(folder / "host.sock"), "t"))
    monkeypatch.setattr(consent, "LOOK_S", 0.1)
    yield app
    app.quit()
    shutil.rmtree(folder)


def test_a_question_ends_unanswered_at_once_when_the_app_goes(world: World, app: App) -> None:
    world.dispatch()
    ship = world.ship()
    world.question()
    time.sleep(0.5)
    assert ship.is_alive()
    gone = time.monotonic()
    app.quit()
    out = ship.done()
    assert time.monotonic() - gone < 3
    assert (out["code"], world.text) == ("ask_unanswered", BEFORE)
    decided = world.payloads("approval.decided")[-1]
    assert (decided["decision"], decided["decided_by"], decided["app_closed"]) == ("timeout", "plugin", True)
    world.stop()
    assert len(world.ctx.hermes.launched) == 1
    assert [p for _, e, p in world.ctx.emitted if e == "worker.ended"][-1]["outcome"] == "ask_unanswered"


def test_a_new_app_that_does_not_know_this_engine_is_no_one_to_ask(world: World, app: App) -> None:
    world.dispatch()
    ship = world.ship()
    world.question()
    app.code = "hx.host.unauthorized"
    assert ship.done()["code"] == "ask_unanswered"


def test_the_look_for_the_app_names_no_secret_and_reads_none(world: World, app: App) -> None:
    world.dispatch()
    ship = world.ship()
    form = world.question()
    time.sleep(0.5)
    form_cancel({"form_id": form["form_id"]})
    ship.done()
    assert len(app.asked) >= 2
    assert {(a["op"], a["service"], a["account"]) for a in app.asked} == {("ping", "", "")}


@pytest.mark.parametrize(
    "code", ["hx.method_not_found", "hx.invalid_params", "hx.invalid_request", "hx.secrets.failed"]
)
def test_an_app_that_does_not_know_the_look_is_not_gone(app: App, code: str) -> None:
    app.code = code
    assert channel.HostChannel().app_gone() is False


def waits_and_can_be_allowed(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    form = world.question()
    time.sleep(1)
    assert ship.is_alive()
    form_submit({"form_id": form["form_id"], "values": {"choice": "once"}})
    assert ship.done()["status"] == "shipped"
    assert world.text == AFTER


@pytest.mark.parametrize("how", ["no channel", "unauthorized"])
def test_a_channel_that_never_answered_is_no_app_that_went(world: World, app: App, how: str) -> None:
    if how == "no channel":
        app.quit()
    else:
        app.code = "hx.host.unauthorized"
    waits_and_can_be_allowed(world)
    assert channel.HostChannel().app_gone() is False


def test_an_app_that_answers_slowly_is_not_gone(world: World, app: App, monkeypatch: pytest.MonkeyPatch) -> None:
    assert channel.HostChannel().app_gone() is False
    monkeypatch.setattr(channel.HostChannel.__init__, "__defaults__", (None, 0.05))
    app.slow = 0.3
    waits_and_can_be_allowed(world)
    assert len(app.asked) > 3


def test_one_look_that_fails_ends_nothing(world: World, app: App, monkeypatch: pytest.MonkeyPatch) -> None:
    looks = iter([True, False, True, False])
    monkeypatch.setattr(channel.HostChannel, "app_gone", lambda _: next(looks, False))
    world.dispatch()
    ship = world.ship()
    form = world.question()
    time.sleep(0.8)
    form_submit({"form_id": form["form_id"], "values": {"choice": "once"}})
    assert ship.done()["status"] == "shipped"
    assert world.text == AFTER


def test_an_engine_no_app_started_waits_as_before(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(channel, "capture_environment", lambda: None)
    assert channel.HostChannel().app_gone() is False


def book(world: World) -> list[dict[str, Any]]:
    path = turns.book_path(world.rt, world.state)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as f:
        f.write(json.dumps({"model": "main/m", "row_ids": [1], "turn_id": "", "children": [CHILD]}) + "\n")
    return turns.models(world.rt, world.state)["turns"][-1]["children"][0]["asked"]


CHILD = {"model": "m", "goal": "g", "status": "running", "summary": "", "child_session_id": "child-1"}


@pytest.mark.parametrize("how", ["once", "session", "ask_declined", "ask_withdrawn"])
def test_what_was_asked_and_how_it_ended_is_kept_for_a_relaunch(world: World, how: str) -> None:
    world.dispatch()
    ship = world.ship()
    form = world.question()
    if how == "ask_declined":
        form_cancel({"form_id": form["form_id"], "note": "my own words"})
    elif how == "ask_withdrawn":
        worker_stop({"session_id": SID, "child_session_id": "child-1"})
    else:
        form_submit({"form_id": form["form_id"], "values": {"choice": how}})
    ship.done()
    world.stop()
    (kept,) = book(world)
    assert (kept["form_id"], kept["title"], kept["ended"]) == (form["form_id"], "Change calc.py?", how)
    assert kept["about"]["files"] == form["about"]["files"]
    assert "my own words" not in json.dumps(kept)


def test_a_stop_and_a_lapse_are_told_apart(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    world.question()
    worker_stop({"session_id": SID, "child_session_id": "child-1"})
    ship.done()
    ended = [p for _, e, p in world.ctx.emitted if e == "form.resolved"][-1]
    assert (ended["status"], ended["why"]) == ("expired", "stopped")


def test_a_long_question_is_kept_with_what_is_left_out() -> None:
    rows = [["+", n, "x" * 90] for n in range(1, 501)] + [[" ", 501, "end"]]
    file = {"path": "a.py", "state": "added", "rows": rows, "add": 500, "del": 0}
    kept = turns._kept_about({"files": [file], "whole": True})
    assert kept["files"][0] == {
        "path": "a.py",
        "state": "added",
        "rows": [],
        "add": 500,
        "del": 0,
        "hidden": {"lines": 500},
    }


def test_code_that_waits_ends_with_the_app_too(world: World, app: App, monkeypatch: pytest.MonkeyPatch) -> None:
    ran: list[Any] = []
    monkeypatch.setattr("boopis.exec.run_exec", lambda *a: ran.append(a) or {"status": "ok"})
    world.dispatch()
    call = world.call(exec_handler, "exec", {"code": "1"})
    world.question()
    app.quit()
    assert (call.done()["code"], ran) == ("ask_unanswered", [])


def asked_all(world: World) -> list[dict[str, Any]]:
    turns.worker_ended(world.rt, world.state, CHILD)
    return [q["about"] for q in book(world)]


def test_one_reply_holds_the_newest_questions_whole_and_the_older_without_rows(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    file = {"path": "a.py", "state": "added", "rows": [["+", 1, "x" * 900]], "add": 1, "del": 0}
    about = {"files": [file], "whole": True}
    size = len(json.dumps(about))
    for n in range(5):
        turns.asked(world.rt, world.state, f"f{n}", "child-1", "Change a.py?", about, "once")
    monkeypatch.setattr(turns, "REPLY_MAX", 5 * size)
    assert asked_all(world) == [about] * 5
    monkeypatch.setattr(turns, "REPLY_MAX", 5 * size - 1)
    kept = asked_all(world)
    assert kept[1:] == [about] * 4
    assert kept[0] == {"files": [file | {"rows": [], "hidden": {"lines": 1}}], "cut": True}
    monkeypatch.setattr(turns, "REPLY_MAX", 2 * size + 20)
    kept = asked_all(world)
    assert kept[3:] == [about] * 2
    assert kept[:3] == [{"files": [], "cut": True}] * 3


def test_a_reply_has_a_bound() -> None:
    assert turns.REPLY_MAX == 512 * 1024
    assert turns.ABOUT_MAX < turns.REPLY_MAX


def test_long_code_is_kept_as_cut_with_what_was_masked() -> None:
    masked = {"lines": 1, "chars": 40}
    kept = turns._kept_about({"code": "x" * turns.ABOUT_MAX, "whole": False, "masked": masked})
    assert kept == {"files": [], "cut": True, "masked": masked}
