"""The main bot (ADR-0066): its record's mark, its skill, that it stays, and the house tool that only it is offered."""

from __future__ import annotations

import json
import socket
import sys
import threading
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from boopis import hermes_api
from boopis.bots import homes, main, rpc, store
from boopis.bots.errors import BotNotFoundError, BotRefusedError
from boopis.bots.service import BotService
from boopis.errors import InvalidParamsError
from boopis.hostops import channel as ch
from boopis.tools import house
from test_bots import FakeHermes, make_profile


@pytest.fixture
def root(tmp_path: Path) -> Path:
    (tmp_path / "profiles").mkdir()
    return tmp_path


@pytest.fixture
def svc(root: Path) -> BotService:
    return BotService(root, FakeHermes(root), now=lambda: datetime(2026, 11, 29, 10, 0, tzinfo=UTC))


def test_what_the_host_makes_it_with_is_the_plugin_s() -> None:
    d = main.describe()
    assert d["name"] == "boopis" == main.NAME
    assert d["role"] == "Your main bot. It makes and runs the others."
    assert "house_propose_team" in d["soul"] and d["skill"] == "boopis-team"
    assert store.clean_look(d["look"]) == {"shape": "squircle", "color": "#1d1d1f"}
    homes.check_name(d["name"])


def test_marking_writes_the_record_and_the_skill_once(root: Path, svc: BotService) -> None:
    path = make_profile(root, "boopis")
    assert not main.is_main(path)
    done = svc.mark_main()
    assert done["record"]["main"] is True and done["written"] is True
    skill = path / "skills" / "boopis-team" / "SKILL.md"
    assert skill.read_text().startswith("---\nname: boopis-team\n")
    assert main.installed_version(skill) == main.SKILL_VERSION
    assert main.is_main(path)
    again = svc.mark_main()
    assert again["written"] is False and again["record"]["main"] is True


def test_only_the_profile_called_boopis_is_ever_the_main_bot(root: Path, svc: BotService) -> None:
    other = make_profile(root, "atlas")
    store.update(other, main=True)  # even a record that says so by hand
    assert not main.is_main(other)
    with pytest.raises(BotNotFoundError):
        svc.mark_main()  # no profile called boopis yet


def test_a_record_that_cannot_be_read_is_not_the_main_bot(root: Path) -> None:
    path = make_profile(root, "boopis")
    (path / "boopis").mkdir()
    (path / "boopis" / "bot.json").write_text("{nope")
    assert not main.is_main(path)


def test_writes_keep_the_mark(root: Path, svc: BotService) -> None:
    make_profile(root, "boopis")
    svc.mark_main()
    rec = svc.write("boopis", {"shape": "circle"}, {"gov": "ungoverned"})
    assert rec["main"] is True and rec["look"]["shape"] == "circle"


def test_guide_keeps_the_main_skill_current_and_leaves_the_owner_s_own(root: Path, svc: BotService) -> None:
    path = make_profile(root, "boopis")
    svc.mark_main()
    skill = path / "skills" / "boopis-team" / "SKILL.md"
    skill.write_text("---\nname: boopis-team\n---\n<!-- boopis-managed: 0 -->\nold\n")
    out = svc.guide("boopis")
    assert out["main_skill"] == {"skill": "boopis-team", "version": main.SKILL_VERSION, "written": True}
    assert skill.read_text() == main.SKILL
    skill.write_text("my own words")
    assert svc.guide("boopis")["main_skill"]["written"] is False
    assert skill.read_text() == "my own words"
    make_profile(root, "atlas")
    assert "main_skill" not in svc.guide("atlas")


def test_the_main_bot_cannot_be_archived_or_deleted(root: Path, svc: BotService) -> None:
    path = make_profile(root, "boopis")
    svc.mark_main()
    with pytest.raises(BotRefusedError, match="stays"):
        svc.archive("boopis")
    with pytest.raises(BotRefusedError, match="stays"):
        svc.delete("boopis", "boopis")
    assert path.is_dir() and not (root / "profiles" / "archived--boopis").exists()


def test_a_bot_the_owner_called_boopis_before_is_theirs_to_archive(root: Path, svc: BotService) -> None:
    make_profile(root, "boopis")  # made by the owner, never marked
    assert svc.archive("boopis")["name"] == "archived--boopis"


def test_the_rpc(root: Path, svc: BotService, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rpc, "service", lambda: svc)
    assert rpc.HANDLERS["bots.main"]({}) == main.describe()
    with pytest.raises(InvalidParamsError):
        rpc.HANDLERS["bots.main"]({"mark": "yes"})
    make_profile(root, "boopis")
    assert rpc.HANDLERS["bots.main"]({"mark": True})["record"]["main"] is True


# ───────── the house tool ─────────
@pytest.fixture
def at_home(root: Path, monkeypatch: pytest.MonkeyPatch) -> Callable[[str], None]:
    """Make this copy of the plugin run in ``<root>/profiles/<name>``, or in the root itself with ``""``."""
    monkeypatch.setattr(homes, "default_root", lambda: root)

    def go(name: str) -> None:
        monkeypatch.setattr(hermes_api, "hermes_home", lambda: str(root / "profiles" / name if name else root))

    return go


@pytest.fixture
def ops_host(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[list[dict[str, Any]]]:
    """A fake host on the channel's socket that answers `team.plan` as the host does, and the probe."""
    if sys.platform == "win32":
        pytest.skip("the channel is a Unix socket")
    monkeypatch.delitem(sys.modules, ch.SLOT, raising=False)
    path = str(tmp_path / "ops.sock")
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(path)
    server.listen(4)
    seen: list[dict[str, Any]] = []

    def loop() -> None:
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            with conn:
                buf = b""
                while b"\n" not in buf:
                    chunk = conn.recv(65536)
                    if not chunk:
                        break
                    buf += chunk
                req = json.loads(buf.split(b"\n")[0])
                seen.append(req)
                result: dict[str, Any] = {"jobs": []}
                if req["op"] == "onboarding.replay":
                    result = {"status": "started"}
                if req["op"] == "team.plan":
                    result = {
                        "plan_hash": "a" * 64,
                        "state": "proposed",
                        "plan": {"actions": [], "problems": [], "notes": []},
                        "expires_at": "x",
                    }
                conn.sendall(
                    (json.dumps({"v": 1, "protocol": ch.PROTOCOL, "ok": True, "result": result}) + "\n").encode()
                )

    threading.Thread(target=loop, daemon=True).start()
    monkeypatch.setenv(ch.SOCKET_ENV, path)
    monkeypatch.setenv(ch.TOKEN_ENV, "tok")
    assert ch.probe()
    yield seen
    server.close()
    sys.modules.pop(ch.SLOT, None)


FRAGMENT = "version: 1\nbots:\n  kai:\n    role: Writes code\n"


def test_the_tool_is_offered_only_in_the_main_bot_s_home_with_the_host(
    root: Path, svc: BotService, at_home: Callable[[str], None], ops_host: list[dict[str, Any]]
) -> None:
    make_profile(root, "boopis")
    make_profile(root, "atlas")
    at_home("boopis")
    assert not house.house_ready(), "not before it is marked the main bot"
    svc.mark_main()
    assert house.house_ready()
    at_home("atlas")
    assert not house.house_ready()
    at_home("")
    assert not house.house_ready(), "the owner's own home has no house tools"


def test_without_the_host_the_tool_is_hidden(
    root: Path, svc: BotService, at_home: Callable[[str], None], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delitem(sys.modules, ch.SLOT, raising=False)
    make_profile(root, "boopis")
    svc.mark_main()
    at_home("boopis")
    assert not house.house_ready()
    out = json.loads(house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team"}))
    assert out["status"] == "refused"
    sys.modules.pop(ch.SLOT, None)


def test_a_proposal_goes_to_the_host_as_team_plan_with_its_job_and_a_stable_key(
    root: Path, svc: BotService, at_home: Callable[[str], None], ops_host: list[dict[str, Any]]
) -> None:
    make_profile(root, "boopis")
    svc.mark_main()
    at_home("boopis")
    out = json.loads(
        house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team for code", "job_id": "onboarding"})
    )
    assert out["status"] == "proposed" and out["plan_hash"] == "a" * 64
    req = ops_host[-1]
    assert req["op"] == "team.plan" and req["dry_run"] is False
    assert req["params"] == {"fragment": FRAGMENT, "reason": "A team for code", "job_id": "onboarding"}
    assert req["id"] == house.key_of(FRAGMENT, "A team for code", "onboarding") and req["id"].startswith(
        "house/onboarding/"
    )
    house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team for code", "job_id": "onboarding"})
    assert ops_host[-1]["id"] == req["id"], "the same plan asked again is the same request"


def test_the_tool_refuses_what_is_not_a_proposal_and_other_bots(
    root: Path, svc: BotService, at_home: Callable[[str], None], ops_host: list[dict[str, Any]]
) -> None:
    make_profile(root, "boopis")
    make_profile(root, "atlas")
    svc.mark_main()
    at_home("boopis")
    asked = len(ops_host)
    for bad in (
        {"reason": "x"},
        {"fragment": " ", "reason": "x"},
        {"fragment": FRAGMENT},
        {"fragment": FRAGMENT, "reason": "two\nlines"},
        {"fragment": FRAGMENT, "reason": "x" * 201},
        {"fragment": "x" * (64 * 1024 + 1), "reason": "x"},
        {"fragment": FRAGMENT, "reason": "x", "job_id": "../no"},
    ):
        assert json.loads(house.propose_team_handler(bad))["code"] == "hx.invalid_params", bad
    at_home("atlas")
    assert json.loads(house.propose_team_handler({"fragment": FRAGMENT, "reason": "x"}))["status"] == "refused"
    assert len(ops_host) == asked, "nothing refused reached the host"


def test_the_replay_asks_the_host_once_and_says_only_what_the_window_did(
    root: Path,
    svc: BotService,
    at_home: Callable[[str], None],
    ops_host: list[dict[str, Any]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ADR-0073: the main bot alone asks for the first run again; a window that is not there is a plain no."""
    make_profile(root, "boopis")
    make_profile(root, "atlas")
    svc.mark_main()
    at_home("atlas")
    asked = len(ops_host)
    assert json.loads(house.replay_onboarding_handler({}))["status"] == "refused"
    assert len(ops_host) == asked, "another bot never reaches the host"
    at_home("boopis")
    assert json.loads(house.replay_onboarding_handler({}))["status"] == "started"
    req = ops_host[-1]
    assert req["op"] == "onboarding.replay" and req["params"] == {} and req["dry_run"] is False and req["id"]

    def no_window(*_: Any, **__: Any) -> dict[str, Any]:
        raise ch.HostOpsError(
            "hx.host.no_window", "The boopis window is not open, so the first run cannot be shown now."
        )

    monkeypatch.setattr(ch.HostOps, "ask", no_window)
    out = json.loads(house.replay_onboarding_handler({}))
    assert out["status"] == "refused" and out["code"] == "hx.host.no_window" and "not open" in out["error"]


def test_the_tool_is_quiet_and_never_reviewed() -> None:
    from boopis.policy.tiers import load
    from boopis.rules.data import load as tables

    assert "house_propose_team" in load().quiet_tools
    assert "house_propose_team" in tables().inert
    assert "house_replay_onboarding" in load().quiet_tools
    assert "house_replay_onboarding" in tables().inert


def _serve(path: str, plan: dict[str, Any] | None = None, state: str = "proposed") -> socket.socket:
    """A host that comes up on ``path`` now: answers the probe and `team.plan`."""
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(path)
    server.listen(4)

    def loop() -> None:
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            with conn:
                buf = b""
                while b"\n" not in buf:
                    chunk = conn.recv(65536)
                    if not chunk:
                        break
                    buf += chunk
                req = json.loads(buf.split(b"\n")[0])
                result: dict[str, Any] = {"jobs": []}
                if req["op"] == "team.plan":
                    result = {
                        "plan_hash": "b" * 64,
                        "state": state,
                        "plan": plan or {"actions": [], "problems": [], "notes": [], "kept": []},
                        "expires_at": "x",
                    }
                conn.sendall(
                    (json.dumps({"v": 1, "protocol": ch.PROTOCOL, "ok": True, "result": result}) + "\n").encode()
                )

    threading.Thread(target=loop, daemon=True).start()
    return server


def test_a_host_that_comes_up_after_the_load_probe_still_gets_the_tool_and_its_plan(
    root: Path,
    svc: BotService,
    at_home: Callable[[str], None],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The race: the probe at load ran before the host's listener was up, so it never answered. The tool must not stay
    hidden, the first ask must say plainly to ask again, and the next ask must reach the host."""
    if sys.platform == "win32":
        pytest.skip("the channel is a Unix socket")
    monkeypatch.delitem(sys.modules, ch.SLOT, raising=False)
    monkeypatch.setattr(ch, "RETRY_AFTER_S", 0.0)
    path = str(tmp_path / "late.sock")
    monkeypatch.setenv(ch.SOCKET_ENV, path)
    monkeypatch.setenv(ch.TOKEN_ENV, "tok")
    make_profile(root, "boopis")
    svc.mark_main()
    at_home("boopis")
    assert ch.capture_environment() is not None
    assert not ch.probe(), "nothing listens yet: the probe at load lost the race"
    assert not ch.available()
    assert house.house_ready(), "the tool is offered: the app started this gateway"
    out = json.loads(house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team"}))
    assert out["status"] == "refused" and out["retry"] is True and out["code"] == "hx.host.unavailable"
    assert "ask again" in out["error"].lower() and "hermes" not in out["error"].lower()
    server = _serve(path)
    try:
        out = json.loads(house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team"}))
        assert out["status"] == "proposed" and out["plan_hash"] == "b" * 64, out
        assert ch.available(), "the answer is remembered"
    finally:
        server.close()
        sys.modules.pop(ch.SLOT, None)


def test_a_miss_is_not_asked_again_at_once_and_a_gateway_without_the_app_asks_nothing(
    root: Path,
    svc: BotService,
    at_home: Callable[[str], None],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delitem(sys.modules, ch.SLOT, raising=False)
    asked: list[float] = []

    def miss(timeout: float = 0.0) -> bool:
        asked.append(timeout)
        sys.modules[ch.SLOT].failed_at = __import__("time").monotonic()  # type: ignore[attr-defined]
        return False

    monkeypatch.setattr(ch, "probe", miss)
    assert not ch.ready(), "no host, nothing asked"
    assert asked == []
    monkeypatch.setenv(ch.SOCKET_ENV, str(tmp_path / "never.sock"))
    monkeypatch.setenv(ch.TOKEN_ENV, "tok")
    assert ch.capture_environment() is not None
    assert not ch.ready() and len(asked) == 1
    assert not ch.ready() and len(asked) == 1, "a tool check every turn does not ask every time"
    monkeypatch.setattr(ch, "RETRY_AFTER_S", 0.0)
    assert not ch.ready() and len(asked) == 2
    sys.modules.pop(ch.SLOT, None)


def test_a_bot_that_is_there_is_said_to_be_there_and_never_new(
    root: Path, svc: BotService, at_home: Callable[[str], None], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    if sys.platform == "win32":
        pytest.skip("the channel is a Unix socket")
    monkeypatch.delitem(sys.modules, ch.SLOT, raising=False)
    path = str(tmp_path / "kept.sock")
    monkeypatch.setenv(ch.SOCKET_ENV, path)
    monkeypatch.setenv(ch.TOKEN_ENV, "tok")
    make_profile(root, "boopis")
    svc.mark_main()
    at_home("boopis")
    plan = {
        "actions": [{"id": "a0", "mark": "+", "target": "bot pixel", "kind": "create_bot", "name": "pixel"}],
        "problems": [],
        "notes": [],
        "kept": [{"name": "kai", "look": {"shape": "circle", "color": "#4fc9a8"}}],
    }
    server = _serve(path, plan)
    try:
        out = json.loads(house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team"}))
        assert out["plan"]["kept"][0]["name"] == "kai"
        assert "kai is already there" in out["next"] and "only the bots in the plan's actions are new" in out["next"]
    finally:
        server.close()
    server = _serve(
        str(tmp_path / "none.sock"), {"actions": [], "kept": [{"name": "kai"}, {"name": "iris"}]}, "nothing_to_do"
    )
    try:
        monkeypatch.setenv(ch.SOCKET_ENV, str(tmp_path / "none.sock"))
        sys.modules.pop(ch.SLOT, None)
        monkeypatch.setenv(ch.TOKEN_ENV, "tok")
        out = json.loads(house.propose_team_handler({"fragment": FRAGMENT, "reason": "A team"}))
        assert out["status"] == "nothing_to_do"
        assert "kai and iris are already there" in out["next"] and out["next"].startswith("Nothing to make")
    finally:
        server.close()
        sys.modules.pop(ch.SLOT, None)


def test_a_home_that_cannot_be_named_is_not_the_main_bot_s_and_hides_its_tools(monkeypatch: pytest.MonkeyPatch) -> None:
    def unknown() -> str:
        raise RuntimeError("no home")

    monkeypatch.setattr(hermes_api, "hermes_home", unknown)
    assert main.is_main_home() is False
    monkeypatch.setattr(main, "is_main_home", unknown)
    assert house.house_ready() is False
