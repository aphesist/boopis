"""The ChatGPT sign-in handed to the runtime (signins/chatgpt.py, ADR-0030 on OpenAI's program): the pool row follows the host's
token and address, over a fake pool and the host's real secret channel, and, with a real engine (``HX_E2E_HERMES_ENV``), the
engine's own Codex provider resolves exactly the token and the address the host holds."""

from __future__ import annotations

import base64
import json
import time
from pathlib import Path
from typing import Any

import pytest
from boopis.hostsecrets.channel import ChannelError
from boopis.signins import chatgpt
from boopis.signins.pool import Grant
from signin_kit import (
    FakeApi,
    Row,
    engine_python,
    ours,
    run_in_engine,
)

PROGRAM = "https://api.openai.com/v1"


def jwt(exp: int) -> str:
    claims = json.dumps({"exp": exp, "scope": "chatgpt.tokens.use.direct"}).encode()
    return "eyJhbGciOiJub25lIn0." + base64.urlsafe_b64encode(claims).decode().rstrip("=") + ".sig"


def api() -> FakeApi:
    return FakeApi("openai-codex")


def mine(a: FakeApi) -> list[Row]:
    return ours(a, chatgpt.SOURCE)


def test_the_row_follows_the_host_s_token_and_address_and_never_carries_a_refresh_token() -> None:
    a = api()
    token = jwt(int(time.time()) + 3600)
    assert chatgpt.sync(lambda: Grant(token, PROGRAM), lambda: a) == "added"
    [row] = mine(a)
    assert (row.access_token, row.refresh_token, row.auth_type) == (token, None, "api_key")
    assert (row.base_url, row.label) == (PROGRAM, "boopis ChatGPT sign-in")
    assert a.pool.rows[0] is row, "the sign-in made in boopis is tried first"
    assert a.pool.rows[1].source == "device_code", "another login of the engine's is left alone"

    writes = a.pool.writes
    assert chatgpt.sync(lambda: Grant(token, PROGRAM), lambda: a) == "kept"
    assert a.pool.writes == writes, "the same token and address write nothing"

    renewed = jwt(int(time.time()) + 7200)
    assert chatgpt.sync(lambda: Grant(renewed, PROGRAM), lambda: a) == "replaced"
    assert [r.access_token for r in mine(a)] == [renewed]

    assert chatgpt.sync(lambda: None, lambda: a) == "removed"
    assert mine(a) == [] and len(a.pool.rows) == 1
    assert chatgpt.sync(lambda: None, lambda: a) == "none"


def test_the_old_codex_backend_is_no_address_of_the_row() -> None:
    assert chatgpt.BASE_URL == PROGRAM
    assert "backend-api" not in chatgpt.BASE_URL


def test_a_host_that_cannot_answer_leaves_the_row_as_it_is() -> None:
    a = api()
    chatgpt.sync(lambda: Grant("t", PROGRAM), lambda: a)

    def gone() -> Grant | None:
        raise ChannelError("no_host", "hx.secrets.unavailable", "gone")

    assert chatgpt.sync(gone, lambda: a) == "no_host"
    assert [r.access_token for r in mine(a)] == ["t"]


def test_it_looks_often_while_no_sign_in_is_held_and_rarely_once_one_is() -> None:
    assert chatgpt.next_wait("added") == chatgpt.next_wait("kept") == chatgpt.EVERY_S
    for outcome in ("none", "removed", "no_host", None):
        assert chatgpt.next_wait(outcome) == chatgpt.WAITING_S  # type: ignore[arg-type]
    assert chatgpt.WAITING_S < chatgpt.EVERY_S


def test_duplicates_left_by_a_crash_collapse_to_one_row() -> None:
    a = api()
    for n in ("a", "b"):
        a.pool.rows.append(Row("openai-codex", n, "x", "api_key", 9, chatgpt.SOURCE, "old"))
    assert chatgpt.sync(lambda: Grant("new", PROGRAM), lambda: a) == "replaced"
    assert [r.access_token for r in mine(a)] == ["new"]


def test_a_grant_never_prints_its_token() -> None:
    assert "secret-token" not in repr(Grant("secret-token", PROGRAM))


def test_the_token_and_address_come_over_the_host_s_real_channel(host_secrets: Any, clean_channel_state: None) -> None:
    token = jwt(int(time.time()) + 3600)
    host_secrets(
        [
            f"boopis.chatgpt/access_token={token}",
            "boopis.chatgpt/refresh_token=rt-host",
            f"boopis.chatgpt/base_url={PROGRAM}",
        ]
    )
    a = api()
    assert chatgpt.sync(pool_api=lambda: a) == "added"
    assert [(r.access_token, r.base_url) for r in mine(a)] == [(token, PROGRAM)]
    assert all(r.refresh_token != "rt-host" for r in a.pool.rows), "the refresh token stays with the host"


def test_a_token_with_no_address_is_a_cut_off_sign_in_and_never_reaches_the_runtime(
    host_secrets: Any, clean_channel_state: None
) -> None:
    host_secrets(["boopis.chatgpt/access_token=old-token", "boopis.chatgpt/refresh_token=rt-host"])
    a = api()
    assert chatgpt.sync(pool_api=lambda: a) == "none"
    assert mine(a) == []
    # one the runtime already held is removed when the host's address goes (the host ends the sign-in)
    a.pool.rows.append(Row("openai-codex", "x", "x", "api_key", 1, chatgpt.SOURCE, "old"))
    assert chatgpt.sync(pool_api=lambda: a) == "removed"
    assert mine(a) == []


def test_signed_out_on_the_host_removes_the_row(host_secrets: Any, clean_channel_state: None) -> None:
    host_secrets([])
    a = api()
    a.pool.rows.append(Row("openai-codex", "x", "x", "api_key", 1, chatgpt.SOURCE, "old"))
    assert chatgpt.sync(pool_api=lambda: a) == "removed"


LIVE = """
import json
from boopis.signins import chatgpt
first = chatgpt.sync()
from hermes_cli import runtime_provider as rp
try:
    r = rp.resolve_runtime_provider(requested="openai-codex")
    got = {"api_key": r["api_key"], "base_url": r["base_url"], "provider": r["provider"], "api_mode": r["api_mode"]}
except Exception as exc:
    got = {"error": type(exc).__name__}
print(json.dumps({"sync": first, "again": chatgpt.sync(), "creds": got}))
"""


def test_the_engine_s_own_codex_provider_resolves_the_host_s_token_and_address(tmp_path: Path) -> None:
    python = engine_python()
    token = jwt(int(time.time()) + 3600)
    home = tmp_path / "home"
    (home / ".hermes").mkdir(parents=True)
    secrets = [
        f"boopis.chatgpt/access_token={token}",
        "boopis.chatgpt/refresh_token=rt-host",
        f"boopis.chatgpt/base_url={PROGRAM}",
    ]
    result = run_in_engine(python, home, tmp_path, secrets, LIVE)
    assert result["sync"] == "added" and result["again"] == "kept", result
    assert result["creds"] == {
        "api_key": token,
        "base_url": PROGRAM,
        "provider": "openai-codex",
        "api_mode": "codex_responses",
    }
    stored = (home / ".hermes" / "auth.json").read_text()
    assert token in stored and "rt-host" not in stored, "only the access token reaches the engine's store"


def test_a_token_the_host_names_no_address_for_is_never_handed_over(monkeypatch: pytest.MonkeyPatch) -> None:
    held = {chatgpt.REF: "t"}
    monkeypatch.setattr(chatgpt.pool, "read_ref", held.get)
    assert chatgpt._read_grant() is None
    held[chatgpt.BASE_URL_REF] = PROGRAM
    assert chatgpt._read_grant() == Grant("t", PROGRAM)


def test_only_a_secret_the_host_does_not_hold_reads_as_signed_out(monkeypatch: pytest.MonkeyPatch) -> None:
    from boopis.hostsecrets.channel import HostChannel

    def failing(kind: Any) -> None:
        def get(_self: HostChannel, _ref: str) -> str:
            raise ChannelError(kind, "hx.secrets.failed", kind)

        monkeypatch.setattr(HostChannel, "get", get)

    failing("not_found")
    assert chatgpt.pool.read_ref(chatgpt.REF) is None
    for kind in ("no_host", "unauthorized", "unavailable", "timeout", "protocol"):
        failing(kind)
        with pytest.raises(ChannelError):
            chatgpt.pool.read_ref(chatgpt.REF)
