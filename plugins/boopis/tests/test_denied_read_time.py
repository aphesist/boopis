from __future__ import annotations

import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import pytest

KIB, MIB = 1 << 10, 1 << 20
SECONDS = {95 * KIB: 3.0, MIB: 3.0, 16 * MIB: 10.0}
RUN = """
import json, os, sys, time
from boopis.bots.rules import from_record
from boopis.policy import SessionPolicy, ToolCall, check
from boopis.policy.denied import CHECK_SECONDS
from boopis.rules import store
home, work, key, unit, size, close = sys.argv[1:7]
size = int(size)
text = (unit * (size // len(unit) + 1))[:size] + close
tool = {"path": "read_file", "command": "terminal"}.get(key, "some_tool")
args = {key: text.split("\\0")} if key == "paths" else {key: text}
began = time.process_time()
bot = from_record("kai", {"approvals": {}}, None) if key == "command" else None
deny = ("Bash(zz *)", "Bash(git *zz)", "Bash(* zz)") if bot else ()
session = SessionPolicy(mode="ungoverned", deny=deny, cwd=work, hermes_home=home, hermes_root=home, bot=bot, rules=store.shipped() if bot else None)
kind = check(ToolCall(tool, args), session).kind
print(json.dumps([kind, time.process_time() - began]))
"""
PATHS = (
    "a/",
    "/*",
    "./",
    "/tmp/..",
    "[",
    "/[",
    "[a]/",
    "$x/",
    "$HOME/",
    "~/",
    "round/",
    "**/",
    "/*a?",
    "\\",
    "{a,b}/",
    "[[:",
    "[[:a:]",
    "{a..b}",
    "*a",
    "a?/",
    "/*/*k",
    "**/a?",
    "$x",
    "${x:-",
)
COMMANDS = (
    "xargs -n1 git ", "xargs git git;", "-x git ", "find -exec git ", "sh ", "bash x ", "sh -x ", "sh;", "eval;", "sh <<A\nA\n", "x!(a) ", "{a,b}}", "}", "{a}", "find -exec ", "find . -exec git x \\;", "xargs a;",
    "$x/$y ", "a\\\n", "&>", ">&", "<<A\nA\n", "if ", "A=1 ", "sudo ", "a{b,c}{", "timeout 1 ", "cd /u;", "\\\\\n", "-c ", "bash -c x ",
    "$(('(('))", "$((", "$((1+(2)", "((",     "$(", "`", "'", '"', "\\", "[", "[a]", "{a,b}", "{", "{a,", "<<A ", "<<'", "(", ")", "$HOME/",
    "/*/*/*/* ", "/**/*k ", "**/", "[[:", "[[:a:]", "$x", "${x:-", "${x:-a}", "$x*", "{a..", "{a..b}", "x@(", "?", "a?/", "*a", "/*/../", "[a-z]*",
    "cd */; ", "$HOME/*/", "/proc/*/*/* ", "h?st$i ", "git \\\n", "xargs -n1 git;", "if git;",
    "/* ", "a/ ", "eval ", "sh -c ", "$'", "a/b ", "((", "$(a) ", "/*", "/**", "/[]a]", "a/", "round/",
)  # fmt: skip


@pytest.fixture(scope="module")
def place(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, Path]:
    top = tmp_path_factory.mktemp("t")
    engine, work = top / "home" / "data" / "eng", top / "project"
    (engine / "profiles").mkdir(parents=True)
    (engine / "gateway.sock").write_text("")
    work.mkdir()
    (work / "round").symlink_to(work)
    return engine, work


def took(place: tuple[Path, Path], key: str, unit: str, size: int, close: str = "") -> tuple[str, float]:
    import json

    limit = SECONDS.get(size, 3.0)
    root = str(Path(__file__).resolve().parents[2])
    command = [sys.executable, "-c", RUN, str(place[0]), str(place[1]), key, unit, str(size), close]
    began = time.monotonic()
    try:
        done = subprocess.run(
            command, capture_output=True, text=True, check=True, timeout=limit + 20, env={"PYTHONPATH": root}
        )
    except subprocess.TimeoutExpired:
        return "still running", time.monotonic() - began
    kind, seconds = json.loads(done.stdout)
    return kind, seconds


def slow(place: tuple[Path, Path], key: str, units: tuple[str, ...], sizes: tuple[int, ...]) -> list[Any]:
    found = []
    for size in sizes:
        for unit in units:
            kind, seconds = took(place, key, unit, size)
            if seconds > SECONDS[size]:
                found.append((unit, size, kind, round(seconds, 1)))
    return found


@pytest.mark.parametrize("key", ["path", "source"])
def test_no_path_or_text_holds_the_check_up(place: tuple[Path, Path], key: str) -> None:
    assert slow(place, key, PATHS, (95 * KIB, MIB, 16 * MIB)) == []


def test_a_word_that_comes_back_at_every_depth_is_judged_once(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    from boopis.policy import SessionPolicy, ToolCall, check, shellread

    asked: list[str] = []
    real = shellread.choices
    monkeypatch.setattr(shellread, "choices", lambda word: (asked.append(word), real(word))[1])
    check(
        ToolCall("terminal", {"command": "eval " * 10 + "ls src"}), SessionPolicy(mode="ungoverned", cwd=str(tmp_path))
    )
    assert sorted(asked) == ["eval", "ls", "src"]


def test_a_pattern_over_many_files_does_not_hold_the_check_up(place: tuple[Path, Path]) -> None:
    many = place[1] / "many"
    for i in range(40):
        (many / f"d{i}").mkdir(parents=True)
        for j in range(500):
            (many / f"d{i}" / f"{'a' * 60}{j}").touch()
    try:
        for word in ("many/*/*", "**/*a*a*a*a*a*b", "many/*/" + "*a" * 200, "many/*/[a-z]*"):
            kind, seconds = took(place, "command", f"cat {word} ", 95 * KIB)
            assert seconds <= SECONDS[95 * KIB], (word, kind, seconds)
    finally:
        shutil.rmtree(many)


@pytest.mark.parametrize(
    "command",
    ["{x" * 250 + "," + "a" * 90_000, "{a,b" * 200 + "}" * 60_000, "{a,b}" + "}" * 90_000],
    ids=["open", "nested", "closed"],
)
def test_no_braces_hold_the_check_up(place: tuple[Path, Path], command: str) -> None:
    kind, seconds = took(place, "command", command, len(command))
    assert seconds <= SECONDS[95 * KIB], (command[:8], kind, seconds)


def test_no_command_holds_the_check_up(place: tuple[Path, Path]) -> None:
    assert slow(place, "command", COMMANDS, (95 * KIB,)) == []
