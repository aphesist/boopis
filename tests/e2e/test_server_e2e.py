"""A server you rent that runs the engine (ADR-0070, phase 4): status, ticket by bearer, wss upgrade, plugin version.
Served by `hermes serve` on 127.0.0.2 (gate on); needs a Hermes install, else skipped. TLS is in the Rust tests."""

from __future__ import annotations

import json
import secrets
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import pytest
from fake_model_server import FakeModelServer
from hx_ws_client import GatewayClient, WSError, _RawWS
from stack import HermesInstall, HermesStack, run_stack

BIND = "127.0.0.2"  # outside the engine's loopback list ({127.0.0.1, ::1, localhost}): the auth gate engages
KEY = "e2e-" + secrets.token_urlsafe(24)


def free_port() -> int:
    with socket.socket() as s:
        s.bind((BIND, 0))
        return int(s.getsockname()[1])


@pytest.fixture(scope="module")
def stack(hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer) -> Iterator[HermesStack]:
    yield from run_stack(
        hermes_install, stack_root, fake_model.url, {}, host_env={"HERMES_DASHBOARD_SESSION_TOKEN": KEY}
    )


@pytest.fixture(scope="module")
def origin(stack: HermesStack) -> Iterator[str]:
    port = free_port()
    proc = subprocess.Popen(
        [str(stack.install.hermes), "serve", "--host", BIND, "--port", str(port), "--skip-build"],
        env=stack.env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base = f"http://{BIND}:{port}"
    try:
        deadline = time.time() + 90
        while time.time() < deadline:
            try:
                urllib.request.urlopen(f"{base}/api/status", timeout=2).read()
                break
            except (urllib.error.URLError, OSError):
                time.sleep(0.5)
        else:
            pytest.fail("hermes serve did not come up")
        yield base
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            proc.kill()


def ticket(origin: str, key: str | None) -> tuple[int, dict[str, object]]:
    req = urllib.request.Request(f"{origin}/api/auth/ws-ticket", method="POST", data=b"")
    if key is not None:
        req.add_header("Authorization", f"Bearer {key}")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, {}


def dial(origin: str, minted: str) -> GatewayClient:
    gw = GatewayClient()
    gw._ws = _RawWS(
        origin.replace("http", "ws", 1) + "/api/ws", ["hermes-gateway-v1", f"hermes-gateway-ticket.{minted}"]
    )
    threading.Thread(target=gw._reader, daemon=True).start()
    return gw


def test_the_status_is_public_and_says_the_gate_is_on(origin: str) -> None:
    with urllib.request.urlopen(f"{origin}/api/status", timeout=10) as r:
        status = json.loads(r.read())
    assert status["auth_required"] is True
    assert status["version"]


def test_only_the_access_key_buys_a_ticket(origin: str) -> None:
    assert ticket(origin, None)[0] in (401, 403)
    assert ticket(origin, "not-the-key")[0] in (401, 403)
    code, body = ticket(origin, KEY)
    assert code == 200
    assert body["ticket"]
    assert body["ttl_seconds"] == 30


def test_a_ticket_opens_the_gateway_once_and_the_plugin_says_its_version(origin: str) -> None:
    _, body = ticket(origin, KEY)
    minted = str(body["ticket"])
    gw = dial(origin, minted)
    try:
        gw.wait_event(lambda e: e.get("type") == "gateway.ready", timeout=30)
        # `hermes serve` has no session authority: `plugin.*` is not served, the version is in the listing
        rows = gw.result("plugins.list", {})["plugins"]
        assert [r["version"] for r in rows if r["name"] == "boopis"]
    finally:
        gw.close()
    with pytest.raises(WSError):  # a ticket is spent by the upgrade that presented it
        dial(origin, minted)


def config(origin: str, method: str = "GET", body: dict[str, object] | None = None) -> dict[str, object]:
    req = urllib.request.Request(
        f"{origin}/api/config" + ("?include_defaults=false" if method == "GET" else ""),
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        got: dict[str, object] = json.loads(r.read())
        return got


def flat(doc: object, prefix: str = "") -> dict[str, object]:
    if isinstance(doc, dict):
        out: dict[str, object] = {}
        for k, v in doc.items():
            out |= flat(v, f"{prefix}{k}.")
        return out
    return {prefix.rstrip("."): doc}


def test_holding_approvals_writes_the_timeout_and_no_other_key(origin: str) -> None:
    before = flat(config(origin))
    assert config(origin, "PUT", {"config": {"approvals": {"timeout": 31536000}}}) == {"ok": True}
    after = flat(config(origin))
    changed = {k for k in before.keys() | after.keys() if before.get(k) != after.get(k)}
    assert changed == {"approvals.timeout"}
    assert after["approvals.timeout"] == 31536000
    assert config(origin, "PUT", {"config": {"approvals": {"timeout": 300}}}) == {"ok": True}
