"""The main bot (ADR-0066) against a real, unmodified engine and the fake model: made the way the host makes it, it is
the one bot offered ``house_propose_team``, and a starter team asked of it in a real turn reaches the host's host-ops
channel as ``team.plan`` for the job ``onboarding``.

The host's channel is a small fake here (a Unix socket that answers as the host's verbs do), handed to the gateway in
its launch environment as the desktop host hands its own. The host's side (the plan store, ``team_plans_list``,
``onboarding_propose``) is the desktop smoke's, against the real app.
"""

from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fake_model_server import ONBOARDING_FRAGMENT, ONBOARDING_SCRIPT, FakeModelServer
from hx_ws_client import GatewayClient
from stack import HermesInstall, HermesStack, run_stack

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="the host's channel is a Unix socket")

JsonObject = dict[str, Any]
MODEL = "claude-opus-5-5"
PROTOCOL = "hx-host-ops-v1"
TOKEN = "e2e-ops-token"
PLAN = "c" * 64


class FakeHost:
    """The host's host-ops channel as the plugin sees it: the probe (``jobs.get``) and ``team.plan``, each request
    kept."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.seen: list[JsonObject] = []
        self._server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._server.bind(str(path))
        self._server.listen(8)
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self) -> None:
        while True:
            try:
                conn, _ = self._server.accept()
            except OSError:
                return
            with conn:
                buf = b""
                while b"\n" not in buf:
                    chunk = conn.recv(65536)
                    if not chunk:
                        break
                    buf += chunk
                if not buf:
                    continue
                req: JsonObject = json.loads(buf.split(b"\n")[0])
                self.seen.append(req)
                if req.get("token") != TOKEN:
                    reply: JsonObject = {"ok": False, "code": "hx.host.unauthorized", "message": "no"}
                elif req["op"] == "jobs.get":
                    reply = {"ok": True, "result": {"jobs": []}}
                elif req["op"] == "team.plan":
                    plan = {
                        "actions": [{"mark": "+", "target": "bot kai", "what": "make it"}],
                        "problems": [],
                        "notes": [],
                    }
                    reply = {
                        "ok": True,
                        "result": {"plan_hash": PLAN, "state": "proposed", "plan": plan, "expires_at": "x"},
                    }
                else:
                    reply = {"ok": False, "code": "hx.method_not_found", "message": "There is no such operation."}
                conn.sendall((json.dumps({"v": 1, "protocol": PROTOCOL, **reply}) + "\n").encode())

    def plans(self) -> list[JsonObject]:
        return [r for r in self.seen if r.get("op") == "team.plan"]

    def close(self) -> None:
        self._server.close()


@pytest.fixture(scope="module")
def host(tmp_path_factory: pytest.TempPathFactory) -> Iterator[FakeHost]:
    # a short folder: a Unix socket's path is limited to about 100 bytes
    folder = Path(f"/tmp/hx-ops-{os.getpid()}")
    folder.mkdir(mode=0o700, exist_ok=True)
    fake = FakeHost(folder / "host-ops.sock")
    yield fake
    fake.close()
    (folder / "host-ops.sock").unlink(missing_ok=True)
    folder.rmdir()


@pytest.fixture(scope="module")
def fake_model() -> Iterator[FakeModelServer]:
    with FakeModelServer(scripts={MODEL: ONBOARDING_SCRIPT}) as server:
        yield server


@pytest.fixture(scope="module")
def stack(
    hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer, host: FakeHost
) -> Iterator[HermesStack]:
    env = {"BOOPIS_HOST_OPS_SOCKET": str(host.path), "BOOPIS_HOST_OPS_TOKEN": TOKEN}
    # ungoverned: the owner's own sessions here run on the user-defined provider, which never runs governed mode
    yield from run_stack(hermes_install, stack_root, fake_model.url, {"mode": "ungoverned"}, host_env=env)


def connect(stack: HermesStack, profile: str | None = None) -> GatewayClient:
    gw = GatewayClient(hermes_bin=str(stack.install.hermes), env=stack.env, profile=profile)
    gw.connect()
    gw.handshake()
    return gw


def make_main_bot(stack: HermesStack) -> Path:
    """What the host's ``bots::main::ensure`` does, then ``bots::prepare``'s steps (as ``test_bot_home_e2e`` runs
    them)."""
    root = connect(stack)
    try:
        main = root.result("plugin.boopis.bots.main", {}, timeout=60)
        assert main["name"] == "boopis"
        made = root.result(
            "profiles.create",
            {"name": "boopis", "description": main["role"], "soul": main["soul"].strip() + "\n", "no_alias": True},
            timeout=90,
        )
        assert made["ok"], made
        root.result(
            "plugin.boopis.bots.write",
            {"name": "boopis", "look": main["look"], "settings": {"gov": "ungoverned", "workspace": "worktree"}},
        )
        marked = root.result("plugin.boopis.bots.main", {"mark": True}, timeout=60)
        assert marked["record"]["main"] is True
    finally:
        root.close()
    home = stack.home / "profiles" / "boopis"
    (home / "plugins").mkdir(exist_ok=True)
    os.symlink(os.path.relpath(stack.home / "plugins" / "boopis", home / "plugins"), home / "plugins" / "boopis")
    stack.hermes("-p", "boopis", "config", "set", "providers.main", json.dumps(stack.config()["providers"]["main"]))
    # one of the settings setup asked for, which the host gives every bot (`bots::CONSENTED`): tools are offered whole
    stack.hermes("-p", "boopis", "config", "set", "tools.tool_search.enabled", "off")
    stack.hermes("-p", "boopis", "config", "set", "model.provider", "main")
    stack.hermes("-p", "boopis", "config", "set", "model.default", MODEL)
    stack.hermes("-p", "boopis", "config", "set", "plugins.entries.boopis.settings.mode", "ungoverned", timeout=120)
    stack.hermes("-p", "boopis", "plugins", "enable", "boopis", timeout=120)
    deadline = time.monotonic() + 60
    while True:  # the running gateway loads the bot's plugin (the host restarts it only when that does not happen)
        bot = connect(stack, "boopis")
        try:
            bot.result("plugin.boopis.describe", {}, timeout=60)
            break
        except Exception:
            if time.monotonic() > deadline:
                raise
        finally:
            bot.close()
        time.sleep(2)
    return home


def turn(gw: GatewayClient, stack: HermesStack, text: str) -> JsonObject:
    created = gw.result(
        "session.create",
        {
            "source": "gui",
            "cwd": str(stack.workdir),
            "request_id": f"req-{time.time_ns()}",
            "model": MODEL,
            "provider": "main",
            "client": {"name": "boopis-e2e", "version": "0"},
        },
        timeout=90,
    )
    sid = created["session_id"]
    start = len(gw.events)
    gw.result("prompt.submit", {"session_id": sid, "text": text, "submission_id": f"sub-{time.time_ns()}"})
    _, done = gw.wait_event(lambda e: e.get("type") == "message.complete" and e.get("session_id") == sid, 180, start)
    return done


def test_the_main_bot_proposes_its_starter_team_through_the_host(
    stack: HermesStack, host: FakeHost, fake_model: FakeModelServer
) -> None:
    home = make_main_bot(stack)
    assert (home / "skills" / "boopis-team" / "SKILL.md").is_file(), "the main bot's skill"
    assert "house_propose_team" in (home / "SOUL.md").read_text(), "the plugin's instructions"
    assert any(r["op"] == "jobs.get" for r in host.seen), "the plugin probed the host's channel at load"
    bot = connect(stack, "boopis")
    try:
        before = len(fake_model.chat_requests())
        done = turn(
            bot, stack, "Propose a starter team for: Code and reviews. Use house_propose_team. Job: onboarding."
        )
        assert (done.get("payload") or {}).get("status") != "error", done
    finally:
        bot.close()
    plans = host.plans()
    assert len(plans) == 1, host.seen
    sent = plans[0]
    assert sent["params"] == {
        "fragment": ONBOARDING_FRAGMENT,
        "reason": "A starter team for code",
        "job_id": "onboarding",
    }
    assert sent["id"].startswith("house/onboarding/") and sent["dry_run"] is False
    asked = fake_model.chat_requests()[before:]
    offered = [r.tool_names for r in asked]
    assert any("house_propose_team" in names for names in offered), f"the main bot is offered the tool: {offered}"
    assert any("house_replay_onboarding" in names for names in offered), f"and the replay (ADR-0073): {offered}"
    results = [m for r in asked for m in r.messages if m.get("role") == "tool"]
    assert any(PLAN in json.dumps(m) for m in results), "the plan's hash came back to the model"


def test_no_other_bot_and_not_the_owner_s_own_sessions_are_offered_the_house_tool(
    stack: HermesStack, host: FakeHost, fake_model: FakeModelServer
) -> None:
    root = connect(stack)
    try:
        made = root.result(
            "profiles.create",
            {"name": "iris", "description": "Writes", "soul": "You write.\n", "no_alias": True},
            timeout=90,
        )
        assert made["ok"], made
    finally:
        root.close()
    home = stack.home / "profiles" / "iris"
    (home / "plugins").mkdir(exist_ok=True)
    os.symlink(os.path.relpath(stack.home / "plugins" / "boopis", home / "plugins"), home / "plugins" / "boopis")
    stack.hermes("-p", "iris", "config", "set", "providers.main", json.dumps(stack.config()["providers"]["main"]))
    # one of the settings setup asked for, which the host gives every bot (`bots::CONSENTED`): tools are offered whole
    stack.hermes("-p", "iris", "config", "set", "tools.tool_search.enabled", "off")
    stack.hermes("-p", "iris", "config", "set", "model.provider", "main")
    stack.hermes("-p", "iris", "config", "set", "model.default", MODEL)
    stack.hermes("-p", "iris", "config", "set", "plugins.entries.boopis.settings.mode", "ungoverned", timeout=120)
    stack.hermes("-p", "iris", "plugins", "enable", "boopis", timeout=120)
    asked_before = len(host.plans())
    for profile in ("iris", None):
        deadline = time.monotonic() + 60
        while True:
            gw = connect(stack, profile)
            try:
                gw.result("plugin.boopis.describe", {}, timeout=60)
                break
            except Exception:
                if time.monotonic() > deadline:
                    raise
            finally:
                gw.close()
            time.sleep(2)
        gw = connect(stack, profile)
        try:
            before = len(fake_model.chat_requests())
            turn(gw, stack, "Propose a starter team for: Code and reviews. Use house_propose_team. Job: onboarding.")
            asked = fake_model.chat_requests()[before:]
            assert asked, "the model was asked"
            assert all("house_propose_team" not in r.tool_names for r in asked), profile
            assert all("house_replay_onboarding" not in r.tool_names for r in asked), profile
        finally:
            gw.close()
    assert len(host.plans()) == asked_before, "nothing reached the host"
