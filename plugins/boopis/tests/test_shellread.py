from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import shell_before
from boopis import policy
from boopis.bots.rules import from_record
from boopis.policy import SessionPolicy, ToolCall, parse_rule
from boopis.policy.data import load_defaults
from boopis.policy.rules import Match, match_rule
from boopis.policy.shellread import Unreadable, plain
from boopis.policy.tiers import load, matches, simple_commands
from hypothesis import given, settings
from hypothesis import strategies as st

PATTERNS = tuple(p for c in load().categories for p in c.commands)
PROGRAMS = frozenset(p[0] for p in PATTERNS)
PIECES = (
    "git", "push", "rm", "-rf", "x", "a/b", "sh", "bash", "-c", "-lc", "sudo", "env", "A=1", "timeout", "5", "xargs", "find", "-exec",
    "echo", "eval", "if", "then", "do", "!", "2", " ", " ", " ", " ", "\n", ";", "&&", "||", "|", "&", "|&", ";;", "'", '"', "\\", "\\\n",
    "$", "$x", "$'", '$"', "`", "$(", ")", "(", "((", "))", "{", "}", ",", "<", ">", ">>", ">&", "2>&1", "&>", ">|", "<>", "<<<", "<<",
    "EOF", "#", "*", "?", "[", "]", "=", "/dev/null", "~", "-", "é", "\t", "\r", "'git push'", '"git push"', "'rm x'", "{git,push}",
)  # fmt: skip
NO_TARGET = re.compile(r"[<>][&|]?\s*(?:[;&|\n<>]|$)")
QUOTED_INPUT = re.compile(r"<&?\s*[^\s;&|<>]*['\"`$(){}\\]")
texts = st.lists(st.sampled_from(PIECES), max_size=14).map("".join)
many = settings(deadline=None, max_examples=max(600, settings.default.max_examples))


def named(commands: list[tuple[str, ...]]) -> set[tuple[str, ...]]:
    return {p for p in PATTERNS for w in commands if matches(w, p)}


@many
@given(texts)
def test_a_command_is_plain_only_if_it_was_and_reads_the_same(text: str) -> None:
    if "\\\n" in text:
        return
    now, before = plain(text), shell_before.split(text)
    if now is None:
        assert before is None or QUOTED_INPUT.search(text), "it was plain before"
        return
    assert before is not None
    if not NO_TARGET.search(text):
        assert [c.words for c in now if c.words] == [c.words for c in before if c.words]
    assert any(c.writes_file for c in now) or not any(c.writes_file for c in before)


@many
@given(texts)
def test_what_a_bot_s_rules_saw_before_they_see_now(text: str) -> None:
    if "\\\n" in text or NO_TARGET.search(text):
        return
    before = named(shell_before.simple_commands(text, PROGRAMS))
    try:
        now = named(simple_commands(text, programs=PROGRAMS))
    except Unreadable:
        return
    assert before <= now


def judged(command: str) -> policy.Decision:
    bot = from_record("kai", {"approvals": {"push": "block"}}, None)
    session = SessionPolicy(mode="ungoverned", cwd="/work", bot=bot)
    return policy.check(ToolCall("terminal", {"command": command}, "s", "c"), session)


PUSHES = (
    "git push", "echo $(g''it push)", "bash <<EOF\ng''it push\nEOF", "git \\\npush", "gi\\\nt push", "git pu\\\nsh", "g''it p\"us\"h", "gi$'t' push", "git p$'ush'", 'git $"push"', "git $'\\x70ush'",
    "git {push,}", "{git,push}", "{ git push; }", "(git push)", "! git push", "echo $(git push)", 'x="$(git push)"', "x=`git push`",
    "A=1 git push", "git push 2>&1", "git 2>/dev/null push", "git &>/dev/null push", ">/dev/null git push", "true; git push # done",
    "eval 'git push'", "eval git push", "bash -c 'git push'", "bash -c 'if true; then git push; fi'", "bash <<EOF\ngit push\nEOF",
    "bash <<< 'git push'", "echo x | xargs -n1 git push", "find . -maxdepth 0 -exec git push \\;", "time git push", "time -p git push",
    "command git push", "git push|cat", "git push&", "cat <<EOF\n$(git push)\nEOF", "true $(( $(git push) 0 ))",
)  # fmt: skip
INSIDE = (
    "{c}", "if true; then {c}; fi", "if false; then :; else {c}; fi", "if {c}; then :; fi", "for i in 1; do {c}; done", "f() {{ {c}; }}; f",
    "while {c}; do break; done", "until {c}; do break; done", "case x in x) {c};; esac", "# don't\n{c}", "true && {c}", "false || {c}",
    "cat <<'E!'\nit's (\nE!\n{c}",
)  # fmt: skip


@pytest.fixture(scope="module")
def stubs(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("bin")
    (folder / "git").write_text('#!/bin/sh\nfor a in "$@"; do [ "$a" = push ] && echo pushed >> "$LOG"; done\nexit 0\n')
    (folder / "git").chmod(0o755)
    for name in ("bash", "sh", "cat", "xargs", "find"):
        found = shutil.which(name)
        if found:
            (folder / name).symlink_to(found)
    return folder


@pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")
@pytest.mark.parametrize("push", PUSHES)
def test_a_push_the_shell_makes_is_blocked_however_it_is_written(stubs: Path, tmp_path: Path, push: str) -> None:
    for around in INSIDE:
        if "EOF" in push and around != "{c}" and not around.endswith("{c}"):
            continue
        if "#" in push and not around.endswith("{c}"):
            continue
        command = around.format(c=push).replace("&;;", "& ;;").replace("&;", "&")
        log = tmp_path / "log"
        log.unlink(missing_ok=True)
        subprocess.run(
            ["bash", "-c", command + "\nwait"],
            cwd=tmp_path,
            env={"PATH": str(stubs), "LOG": str(log), "HOME": str(tmp_path), "LC_ALL": os.environ.get("LC_ALL", "C")},
            capture_output=True,
            check=False,
            stdin=subprocess.DEVNULL,
            timeout=30,
        )
        assert log.exists(), f"bash makes no push of {command!r}"
        got = judged(command)
        assert (got.kind, got.rule) == ("block", "push"), command


@pytest.mark.parametrize(
    "command",
    [
        "git log > push",
        "git \\\nstatus",
        "if true; then git pull; fi",
        "echo 'git push'",
        'git commit -m "push the button"',
        "git commit -F - <<'EOF'\nPush later\nEOF",
        'for f in *.py; do git add "$f"; done',
        "find . -name push -exec git add {} +",
        "ls # and push",
        "git stash 2>&1 | tail -3",
    ],
)
def test_a_command_that_does_not_push_is_not_blocked(command: str) -> None:
    assert judged(command).kind == "allow"


def test_a_bot_s_rule_sees_a_push_after_an_option() -> None:
    assert judged("git -C . push").rule == "push"


def ruled(command: str, *, deny: tuple[str, ...] = (), ask: tuple[str, ...] = ()) -> str:
    session = SessionPolicy(mode="ungoverned", cwd="/work", deny=deny, ask=ask)
    return policy.check(ToolCall("terminal", {"command": command}, "s", "c"), session).kind


@pytest.mark.parametrize("push", PUSHES)
def test_the_owner_s_own_rule_sees_every_push_a_bot_s_rule_sees(push: str) -> None:
    for around in INSIDE:
        if ("EOF" in push or "#" in push) and not around.endswith("{c}"):
            continue
        command = around.format(c=push)
        assert ruled(command, deny=("Bash(git push:*)",)) == "block", command
        assert ruled(command, ask=("Bash(git push:*)",)) == "approve", command


RULES = (
    "Bash(git push:*)",
    "Bash(git push)",
    "Bash(rm *)",
    "Bash(* push)",
    "Bash(git*push)",
    "Bash(sudo *)",
    "Bash(x)",
    "Bash(a/b*)",
)


@many
@given(texts, st.sampled_from(RULES))
def test_the_owner_s_rules_match_all_they_matched(text: str, rule: str) -> None:
    if "\\\n" in text or NO_TARGET.search(text) or not text.strip():
        return
    before = shell_before.rule_matches(parse_rule(rule), text, load_defaults())
    assert not before or ruled(text, deny=(rule,)) == "block"


@pytest.mark.parametrize(
    "command",
    ["git log > push", "if true; then git pull; fi", "echo 'git push'", 'git commit -m "git push later"', "! git status", "ls # git push",
     "xargs -n1 git add", "find . -name push", "git stash && git pull", "sudo -u me git pull"],
)  # fmt: skip
def test_the_owner_s_rule_leaves_other_commands_alone(command: str) -> None:
    assert ruled(command, deny=("Bash(git push:*)",)) == "allow"


def test_the_owner_s_rule_sees_a_command_with_and_without_what_runs_it() -> None:
    command = "if true; then sudo rm x; fi"
    assert ruled(command, deny=("Bash(sudo *)",)) == ruled(command, deny=("Bash(rm *)",)) == "block"
    assert ruled(command, deny=("Bash(ls *)",)) == "allow"


def test_the_owner_s_rule_refuses_a_command_that_cannot_be_followed() -> None:
    call = ToolCall("terminal", {"command": "echo x" + "{a,b}" * 12}, "s", "c")
    assert plain(call.args["command"]) is not None
    assert match_rule(parse_rule("Bash(rm *)"), call, "/work", load_defaults(), deny_like=True) is Match.UNKNOWN
