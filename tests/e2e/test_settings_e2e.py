from __future__ import annotations

import http.client
import json
import os
import re
import shutil
import socket
import subprocess
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlparse

import pytest
from fake_model_server import FakeModelServer
from hx_ws_client import GatewayClient
from stack import HermesInstall, HermesStack, open_gateway, run_stack

ROOT = Path(__file__).resolve().parents[2]
EARLY = ROOT / "apps" / "desktop" / "src-tauri" / "src" / "setup" / "early.rs"
RUST_TEST = "the_running_engine_takes_and_shows_settings_and_boards_with_no_command_started"
Json = dict[str, object]

PROBE = """
import os
import types


def register(ctx):
    def read(params, **_):
        from agent.delegation_backends import saved_backend
        from hermes_cli import source_check
        from hermes_cli import update_channel as channel
        from pm.install import lazy_installs_allowed

        class Asked(Exception):
            pass

        def ask(*_a, **_k):
            raise Asked

        supported, resolve = source_check._unsupported_reason, channel.resolve_update_channel
        source_check._unsupported_reason = lambda *_a, **_k: None
        channel.resolve_update_channel = ask
        try:
            looks = source_check.check_for_updates(passive=True).get("reason") != "disabled"
        except Asked:
            looks = True
        finally:
            source_check._unsupported_reason = supported
            channel.resolve_update_channel = resolve
        boopis = types.SimpleNamespace(_manager=ctx._manager, plugin_id="boopis")
        switch = os.environ.pop("HERMES_DISABLE_LAZY_INSTALLS", None)
        try:
            installs = lazy_installs_allowed()
        finally:
            if switch is not None:
                os.environ["HERMES_DISABLE_LAZY_INSTALLS"] = switch
        return {
            "updates.check": looks,
            "security.allow_lazy_installs": installs,
            "delegation.backend": saved_backend(),
            "injection": type(ctx)._gateway_injection_allowed(boopis),
            "pid": os.getpid(),
        }

    ctx.register_rpc("read", read)
"""


def ask_socket(home: Path, request: Json) -> Json:
    path = home / "gateway.sock"
    pointer = home / "gateway.sock.path"
    if pointer.exists():
        path = Path(pointer.read_text().strip())
    with socket.socket(socket.AF_UNIX) as s:
        s.connect(str(path))
        s.sendall(json.dumps({"protocol": 1, "id": 1, **request}).encode() + b"\n")
        raw = b""
        while not raw.endswith(b"\n") and (part := s.recv(65536)):
            raw += part
    answer: Json = json.loads(raw)
    assert answer["ok"] is True, answer
    result = answer["result"]
    assert isinstance(result, dict)
    return result


def put(stack: HermesStack, config: Json) -> None:
    who = ask_socket(stack.home, {"verb": "identify"})
    params = {"profile_id": str(stack.home), "instance_id": who["instance_id"], "purpose": "native-http"}
    ticket = ask_socket(stack.home, {"verb": "session-ticket", "params": params})["ticket"]
    at = urlparse(str(who["api_origin"]))
    link = http.client.HTTPConnection(str(at.hostname), at.port, timeout=30)
    headers = {"x-hermes-gateway-ticket": str(ticket), "content-type": "application/json"}
    link.request("PUT", "/api/config", json.dumps({"config": config}), headers)
    answer = link.getresponse()
    assert (answer.status, json.loads(answer.read())) == (200, {"ok": True})
    link.close()


@pytest.fixture(scope="module")
def stack(hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer) -> Iterator[HermesStack]:
    if not hermes_install.bundled:
        pytest.skip("the host reads and writes settings this way on the bundled engine only")
    probe = stack_root / "hermes-home" / "plugins" / "probe"
    probe.mkdir(parents=True)
    (probe / "plugin.yaml").write_text(
        "name: probe\nversion: 0.0.1\nmanifest_version: 2\ndescription: reads settings\nkind: standalone\n"
    )
    (probe / "__init__.py").write_text(PROBE)
    locks = {"HERMES_GATEWAY_LOCK_DIR": str(stack_root / "locks")}
    config = {"plugins": {"enabled": ["boopis", "probe"]}}
    yield from run_stack(hermes_install, stack_root, fake_model.url, {"mode": "ungoverned"}, config, locks)


@pytest.fixture(scope="module")
def gateway(stack: HermesStack, stack_root: Path) -> Iterator[GatewayClient]:
    with open_gateway(stack, stack_root / "frames.jsonl") as gw:
        yield gw


def new_session(gw: GatewayClient, stack: HermesStack, fake: FakeModelServer, toolsets: list[str]) -> list[Json]:
    created = gw.result("session.create", {"cwd": str(stack.workdir), "source": "gui", "toolsets": toolsets})
    sid = str(created["session_id"])
    seen = len(fake.chat_requests())
    start = len(gw.events)
    gw.result("prompt.submit", {"session_id": sid, "submission_id": f"s-{seen}", "text": "@@reply ok@@"}, timeout=60)
    gw.wait_event(lambda e: e.get("type") == "message.complete" and e.get("session_id") == sid, 90, start)
    asked: list[Json] = [{"model": r.model, "tools": r.tool_names} for r in fake.chat_requests()[seen:]]
    assert asked, [e for e in gw.events[start:] if e.get("type") == "message.complete"]
    return asked


def test_each_setting_that_needs_no_restart_is_used_by_the_engine_that_runs(
    gateway: GatewayClient, stack: HermesStack, fake_model: FakeModelServer
) -> None:
    listed = re.search(r"READ_WHEN_USED: &\[&str\] = &\[(.*?)\];", EARLY.read_text(), re.S)
    assert listed
    left = set(re.findall(r'"([^"]+)"', listed[1]))
    pid = gateway.result("plugin.probe.read", {})["pid"]

    for value in (True, False, True):
        put(stack, {"updates": {"check": value}, "security": {"allow_lazy_installs": value}})
        now = gateway.result("plugin.probe.read", {})
        assert now["updates.check"] is value
        assert now["security.allow_lazy_installs"] is value
    put(stack, {"updates": {"check": False}, "security": {"allow_lazy_installs": False}})
    left -= {"updates.check", "security.allow_lazy_installs"}

    for backend in ("boopis", "default"):
        put(stack, {"delegation": {"backend": backend}})
        assert gateway.result("plugin.probe.read", {})["delegation.backend"] == backend
    left -= {"delegation.backend"}

    for allowed in (True, False):
        put(stack, {"plugins": {"entries": {"boopis": {"allow_gateway_injection": allowed}}}})
        assert gateway.result("plugin.probe.read", {})["injection"] is allowed
    left -= {"plugins.entries.boopis.allow_gateway_injection"}

    for model in ("claude-opus-5-5", "claude-fable-5-2"):
        ladder = {"tiers": [{"name": "one", "model": f"openrouter/{model}"}]}
        put(stack, {"plugins": {"entries": {"boopis": {"settings": {"ladder": ladder}}}}})
        assert model in json.dumps(gateway.result("plugin.boopis.describe", {})["frontier"]["tiers"])
    left -= {"plugins.entries.boopis.settings.ladder"}

    for provider, model in (("openrouter", "claude-fable-5-2"), ("main", "claude-opus-5-5")):
        put(stack, {"model": {"provider": provider, "default": model}})
        asked = new_session(gateway, stack, fake_model, ["boopis"])
        assert model in {r["model"] for r in asked}, asked
    left -= {"model.provider", "model.default"}

    put(stack, {"tools": {"tool_search": {"enabled": "off"}}})
    direct = new_session(gateway, stack, fake_model, ["boopis"])
    put(stack, {"tools": {"tool_search": {"enabled": "on"}}})
    behind = new_session(gateway, stack, fake_model, ["boopis"])
    assert not any("tool_search" in str(r["tools"]) for r in direct), direct
    assert any("tool_search" in str(r["tools"]) for r in behind), behind
    left -= {"tools.tool_search.enabled"}

    assert not left, f"a setting that skips the restart is not tried here: {left}"
    assert gateway.result("plugin.probe.read", {})["pid"] == pid, "one engine all along"


@pytest.mark.skipif(shutil.which("cargo") is None, reason="no cargo here: the host's own code is not run")
def test_the_host_writes_and_reads_with_no_command_started(stack: HermesStack, tmp_path: Path) -> None:
    stack.hermes("kanban", "create", "a card", "--assignee", "kai", "--triage")
    said = tmp_path / "commands"
    launcher = tmp_path / "hermes"
    launcher.write_text(f'#!/bin/sh\necho "$*" >> "{said}"\nexit 1\n')
    launcher.chmod(0o755)
    spec = tmp_path / "settings.json"
    locks = stack.host_env["HERMES_GATEWAY_LOCK_DIR"]
    places = {"hermes": launcher, "home": stack.home, "commands": said, "pycache": tmp_path / "pycache", "locks": locks}
    spec.write_text(json.dumps({k: str(v) for k, v in places.items()}))
    test = f"hermes::settings::tests::gateway::{RUST_TEST}"
    done = subprocess.run(
        ["cargo", "test", "-p", "boopis-host", "--lib", RUST_TEST, "--", "--ignored", "--exact", test],
        cwd=ROOT / "apps" / "desktop" / "src-tauri",
        env={**os.environ, "BOOPIS_E2E_SETTINGS": str(spec)},
        capture_output=True,
        text=True,
        timeout=1500,
        check=False,
    )
    assert done.returncode == 0, done.stdout + done.stderr
    assert "1 passed" in done.stdout, done.stdout
