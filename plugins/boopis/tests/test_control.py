"""Take over (spec bots-computer 2b): while a person is in control of a bot's screen its next tool call waits at the
engine's approval gate, and nothing else can let it through."""

from __future__ import annotations

import json
import time
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import pytest
from boopis import budget, control, hooks
from boopis.bots import homes, rules, store
from boopis.control import rpc as control_rpc
from boopis.errors import InvalidParamsError
from boopis.hermes_api import bind
from boopis.policy.types import Decision
from boopis.session import Runtime
from support import FakeCtx

SID = "local-bot-1"
Make = Callable[..., Runtime]


@pytest.fixture
def root(tmp_path: Path) -> Path:
    path = tmp_path / "engine"
    (path / "profiles" / "kai").mkdir(parents=True)
    return path


@pytest.fixture
def make(root: Path, project: Path) -> Make:
    def build(record: Mapping[str, Any] | None = None, bot: bool = True, ask: str = "") -> Runtime:
        home = root / "profiles" / "kai" if bot else root
        if record is not None:
            store.update(home, settings=record.get("settings"), approvals=record.get("approvals"))
        rules.forget_cache()
        ctx = FakeCtx({"mode": "ungoverned", **({"permissions": {"ask": [ask]}} if ask else {})}, cwd=str(project))
        bind(ctx)
        runtime = Runtime(ctx, home=home, root=root)
        hooks.install(runtime)
        return runtime

    return build


def tool(n: int = 1, name: str = "read_file") -> dict[str, Any] | None:
    return hooks.pre_tool_call(tool_name=name, args={"path": "a.txt"}, session_id=SID, tool_call_id=f"c{n}")


def kai(root: Path) -> Path:
    return root / "profiles" / "kai"


# ---------------------------------------------------------------- the hold


def test_a_bot_nobody_holds_runs_as_before(make: Make) -> None:
    make()
    assert tool() is None


def test_while_the_person_is_in_control_the_next_call_waits_at_the_approval_gate(make: Make, root: Path) -> None:
    make()
    control.write(kai(root), True)
    held = tool()
    assert held is not None and held["action"] == "approve"
    assert held["rule_key"].startswith(control.RULE_PREFIX)
    # the app knows the card by these exact words (apps/desktop/ui/src/host/live/holds.ts `heldWords`): keep the two in step
    assert held["message"] == (
        "kai is paused: a person is in control of its screen. This step waits and goes ahead when they hand control back. "
        "Do not try another tool and do not end the task; wait."
    )


def test_every_card_has_a_key_of_its_own_so_an_always_answer_cannot_carry_over(make: Make, root: Path) -> None:
    make()
    control.write(kai(root), True)
    keys = {(tool(n) or {})["rule_key"] for n in range(5)}
    assert len(keys) == 5


def test_handing_back_lets_the_next_call_through_and_a_second_hold_holds_again(make: Make, root: Path) -> None:
    make()
    control.write(kai(root), True)
    assert (tool() or {})["action"] == "approve"
    control.write(kai(root), False)
    assert tool() is None
    control.write(kai(root), True)
    assert (tool() or {})["action"] == "approve"


def test_a_hold_that_is_not_renewed_ends_by_itself(make: Make, root: Path) -> None:
    make()
    control.write(kai(root), True, ttl_s=control.MIN_TTL_S, now=time.time() - 60)
    assert tool() is None


def test_a_hold_renewed_keeps_the_time_it_began(root: Path) -> None:
    first = control.write(kai(root), True, now=1000.0)
    again = control.write(kai(root), True, now=1030.0)
    assert first is not None and again is not None
    assert again.since == 1000.0 and again.until == pytest.approx(1030.0 + control.TTL_S)
    assert control.read(kai(root), now=1000.0 + control.TTL_S + 31) is None


@pytest.mark.parametrize(
    "text", ["{", "[]", '{"held": "yes"}', '{"held": true}', '{"held": true, "since": 1, "until": "x"}']
)
def test_a_file_that_cannot_be_read_holds_until_the_host_writes_it_again(make: Make, root: Path, text: str) -> None:
    make()
    path = control.path(kai(root))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    assert (tool() or {})["action"] == "approve"
    control.write(kai(root), False)
    assert tool() is None


def test_a_file_that_is_not_a_file_or_is_too_big_holds(make: Make, root: Path) -> None:
    make()
    path = control.path(kai(root))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.mkdir()
    assert (tool() or {})["action"] == "approve"
    path.rmdir()
    path.write_text(json.dumps({"held": False, "pad": "x" * 4000}))
    assert (tool() or {})["action"] == "approve"


def test_the_owner_s_own_profile_is_never_held(make: Make, root: Path) -> None:
    make(bot=False)
    control.write(root, True)
    assert tool() is None


def test_a_bot_is_held_alone(make: Make, root: Path) -> None:
    (root / "profiles" / "iris").mkdir()
    make()
    control.write(root / "profiles" / "iris", True)
    assert tool() is None


# ---------------------------------------------------------------- what else says


def test_a_refusal_of_the_policy_stands_and_the_hold_gives_way_to_nothing_but_it(make: Make, root: Path) -> None:
    rt = make()
    control.write(kai(root), True)
    assert hooks._control_gate(rt, Decision("block", message="no", reason="deny_rule")).kind == "block"  # pyright: ignore[reportPrivateUsage]


def test_a_card_of_the_policy_is_kept_for_the_person_to_answer_and_is_not_the_hold(make: Make, root: Path) -> None:
    rt = make()
    control.write(kai(root), True)
    ask = Decision("approve", message="ask", rule_key="rule:x", reason="ask_rule")
    kept = hooks._control_gate(rt, ask)  # pyright: ignore[reportPrivateUsage]
    assert kept == ask and kept.reason != "control_held"  # the app answers only the hold's own words, never this card


def test_a_policy_that_asks_is_answered_by_its_own_card_while_held(make: Make, root: Path) -> None:
    make(ask="Bash(git push *)")
    control.write(kai(root), True)
    card = hooks.pre_tool_call(
        tool_name="terminal", args={"command": "git push origin x"}, session_id=SID, tool_call_id="c1"
    )
    assert card is not None and card["action"] == "approve"
    assert not card["rule_key"].startswith(control.RULE_PREFIX) and "paused" not in card["message"]


def test_a_rewrite_cannot_share_a_verdict_with_the_hold_so_the_call_is_turned_away(make: Make, root: Path) -> None:
    rt = make()
    control.write(kai(root), True)
    rewrite = Decision("modify", args={"title": "t"}, reason="kanban")
    out = hooks._control_gate(rt, rewrite)  # pyright: ignore[reportPrivateUsage]
    assert (
        out.kind == "block"
        and out.reason == "control_held"
        and "try it again after they hand control back" in out.message
    )
    control.write(kai(root), False)
    assert hooks._control_gate(rt, rewrite) == rewrite  # pyright: ignore[reportPrivateUsage]


def test_the_run_cap_keeps_its_own_card_while_the_hold_is_on(make: Make, root: Path) -> None:
    rt = make({"settings": {"cap": "0.20"}})
    hooks.system_prompt_section({"session_id": SID, "model": "m", "provider": "p"})
    hooks.pre_llm_call(session_id=SID, model="m", user_message="go", turn_id="t1")
    rt.state(SID).run.spent_usd = 5.0
    control.write(kai(root), True)
    card = tool()
    assert card is not None and card["rule_key"].startswith(
        budget.run.RULE_PREFIX
    )  # the person's card, answered by the person
    assert len(rt.pauses) == 1


def test_an_answer_at_a_hold_s_card_is_not_a_budget_answer(make: Make, root: Path) -> None:
    rt = make()
    control.write(kai(root), True)
    held = tool() or {}
    hooks.post_approval_response(pattern_key="plugin_rule:" + held["rule_key"], choice="timeout")
    assert rt.pauses == {}
    assert (tool() or {})["action"] == "approve"  # denied by the gate's timeout: the next call is held again


# ---------------------------------------------------------------- the RPC


def test_the_host_holds_and_releases_a_bot_over_the_rpc(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(homes, "default_root", lambda: root)
    assert control_rpc.control_state({"name": "kai"}) == {"held": False}
    held = control_rpc.control_set({"name": "kai", "held": True, "ttl_s": 30})
    assert held["held"] is True and held["until"] - held["since"] == pytest.approx(30, abs=1)
    assert control_rpc.control_state({"name": "kai"})["held"] is True
    assert control_rpc.control_set({"name": "kai", "held": False}) == {"held": False}
    assert control_rpc.control_state({"name": "kai"}) == {"held": False}


@pytest.mark.parametrize(
    "params",
    [
        {"name": "kai"},
        {"name": "kai", "held": 1},
        {"name": "kai", "held": True, "ttl_s": 1},
        {"name": "kai", "held": True, "ttl_s": 9999},
        {"name": "kai", "held": True, "ttl_s": True},
        {"name": "../kai", "held": True},
        {"name": "default", "held": True},
    ],
)
def test_the_rpc_refuses_what_it_does_not_understand(
    root: Path, monkeypatch: pytest.MonkeyPatch, params: dict[str, Any]
) -> None:
    monkeypatch.setattr(homes, "default_root", lambda: root)
    with pytest.raises(Exception) as caught:
        control_rpc.control_set(params)
    assert isinstance(caught.value, InvalidParamsError) or "default profile" in str(caught.value)


def test_a_profile_that_is_not_there_is_not_held(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(homes, "default_root", lambda: root)
    with pytest.raises(Exception, match="no profile called ghost"):
        control_rpc.control_set({"name": "ghost", "held": True})
    assert not (root / "profiles" / "ghost").exists()
