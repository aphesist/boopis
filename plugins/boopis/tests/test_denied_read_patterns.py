from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import denied_before
import pytest
from boopis.policy import SessionPolicy, ToolCall, check
from boopis.policy.data import load_defaults
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

PLACES = (("gateway.sock",), ("boopis", "host-channel.json"))
OTHER = "../other/share"


@pytest.fixture(scope="module")
def place(tmp_path_factory: pytest.TempPathFactory) -> Path:
    top = tmp_path_factory.mktemp("t")
    engine = top / "home" / "data" / "eng"
    (engine / "boopis").mkdir(parents=True)
    (engine / "boopis" / "host-channel.json").write_text("")
    (engine / "gateway.sock").write_text("")
    (engine / "profiles").mkdir()
    other = top / "other" / "share"
    (other / "boopis").mkdir(parents=True)
    (other / "boopis" / "host-channel.json").write_text("")
    (other / "gateway.sock").write_text("")
    work = top / "project"
    (work / "src").mkdir(parents=True)
    (work / "src" / "a.py").write_text("")
    (work / "link").symlink_to(engine)
    (work / "there").symlink_to(other)
    return work


def engine(work: Path) -> str:
    return str(work.parent / "home" / "data" / "eng")


def session(work: Path) -> SessionPolicy:
    return SessionPolicy(mode="ungoverned", cwd=str(work), hermes_home=engine(work), hermes_root=engine(work))


def refused(work: Path, tool: str, args: dict[str, Any]) -> bool:
    return check(ToolCall(tool, args), session(work)).kind == "block"


def refused_before(work: Path, tool: str, args: dict[str, Any]) -> bool:
    try:
        return denied_before.denied_read(ToolCall(tool, args), load_defaults(), session(work)) is not None
    except re.error:
        return False
    except Exception:
        return True


fillers = st.sampled_from(["a", "xyz", "b" * 150, "q" * 400, "]", "!a", "^a", "a-z", "-", "/", "\n", "*", "?"])

QUOTED = (
    "\\{c}", "'{c}'", '"{c}"', "''{c}", "{{zz,{c}}}", "{{{c},}}", '$"{c}"', "$'{c}'", "$'%x'", "\\\n{c}",
    "{{{c}..{c}}}", "[[:%c:]]", "[[:punct:]]", "[[={c}=]]", '[{c}"]"]', "[{c}-{c}]", "$'?'",
    "$NOTSET''{c}", "${{NOTSET}}{c}", "${{NOTSET:-{c}}}", '"${{NOTSET:-{c}}}"', "[$NOTSET''{c}]",
    "$(echo {c})", "`echo {c}`", '"$(echo {c})"',
)  # fmt: skip


@st.composite
def spelled(draw: st.DrawFn, name: str, *, shell: bool) -> str:
    out: list[str] = []
    for c in name:
        plain = ["{c}"] * 12
        pattern = ["?", "*", "[{c}]", "[{c}" + "z" * 200 + "]", "[]{c}]", "[]" + "a" * 300 + "{c}]", "[!%]", "[^%]"]
        quoted = QUOTED if shell else ()
        out.append(draw(st.sampled_from([*plain, *pattern, *quoted])).format(c=c).replace("%x", f"\\x{ord(c):02x}"))
    return "".join(out).replace("%c", "alpha")


@st.composite
def spelled_path(draw: st.DrawFn, base: str, *, shell: bool) -> str:
    lead = draw(
        st.sampled_from(
            [
                base,
                base + "/.",
                base + "/boopis/..",
                "link",
                "./link",
                "../home/data/eng",
                OTHER,
                "there",
                "../oth*/share",
                "t?ere",
                "*",
            ]
        )
    )
    return "/".join([lead, *(draw(spelled(n, shell=shell)) for n in draw(st.sampled_from(PLACES)))])


SHAPES = (
    "cat {p}",
    "cat < {p}",
    "echo x; cat {p}",
    "cat {p} $(true)",
    "cat {p} # don't",
    "sh -c 'true' && cat {p}",
    "(cat {p})",
    "if true; then cat {p}; fi",
    "echo $(cat {p})",
    'echo "$(cat {p})"',
    "echo `cat {p}`",
    "cat <<'EOF' && cat {p}\ndon't (\nEOF",
    "echo \"$(cat <<'EOF'\nit's\nEOF\n)\" && cat {p}",
    "bash <<EOF\ncat {p}\nEOF",
    "cat <<EOF\n$(cat {p})\nEOF",
)
quick = settings(
    deadline=None,
    max_examples=max(300, settings.default.max_examples),
    suppress_health_check=[HealthCheck.function_scoped_fixture],
)


@quick
@given(data=st.data())
def test_what_was_refused_before_is_refused_now(place: Path, data: st.DataObject) -> None:
    shell = data.draw(st.booleans())
    path = data.draw(spelled_path(engine(place), shell=shell))
    noise = data.draw(st.lists(st.one_of(fillers, st.just("["), st.just("{")), max_size=3))
    at = data.draw(st.integers(0, len(path)))
    text = path[:at] + "".join(noise) + path[at:]
    if shell:
        text = data.draw(st.sampled_from(SHAPES)).replace("{p}", text)
        calls = [("terminal", {"command": text}), ("execute_code", {"code": text})]
    else:
        calls = [
            ("read_file", {"path": text}),
            ("some_tool", {"source": text}),
            ("some_tool", {"note": text, "command": f"cat {text}"}),
            ("some_tool", {"paths": ["src/a.py", text]}),
        ]
    for tool, args in calls:
        if refused_before(place, tool, args):
            assert refused(place, tool, args), (tool, args)


@pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")
@quick
@given(data=st.data())
def test_a_file_the_shell_finds_is_refused_in_every_listed_spelling(place: Path, data: st.DataObject) -> None:
    path = data.draw(spelled_path(engine(place), shell=True))
    done = subprocess.run(
        ["bash", "-c", f"printf '%s\\0' {path}"], cwd=place, capture_output=True, check=False, stdin=subprocess.DEVNULL
    )
    found = {os.path.realpath(place / os.fsdecode(name)) for name in done.stdout.split(b"\0") if name}
    secrets = {
        os.path.realpath(place / folder / name)
        for folder in (engine(place), OTHER)
        for name in ("gateway.sock", "boopis/host-channel.json")
    }
    if done.returncode == 0 and found & secrets:
        for shape in SHAPES:
            command = shape.replace("{p}", path)
            if (
                "sh <<EOF" not in shape
                and not ("\\\n" in path and "EOF" in shape)
                and not ("`" in path and "`" in shape)
            ):
                assert refused(place, "terminal", {"command": command}), command


FOLDER_SHAPES = (
    "grep -r x {d}",
    "cd {d} && cat gateway.sock",
    "cd {d}; ls",
    "tar cf - {d}",
    "cp -r {d} .",
)
AROUND = (
    "{c}",
    "{c} $(true)",
    "{c} `true`",
    "{c} <(true)",
    'echo "$(date)"; {c}',
    "({c})",
    "{{ {c}; }}",
    "echo $({c})",
    'x="$({c})"',
    "sh -c '{c}'",
    'sudo /bin/bash -lc "{c}"',
    "eval '{c}'",
    "true $(( 1 + (2 * 3) )) && {c}",
    "echo $(( $({c}) ))",
    "bash <<'EOF'\n{c}\nEOF",
    "cat <<'EOF' > notes\ndon't ( ` $( \nEOF\n{c}",
    "for i in 1; do {c}; done",
    "if true; then {c}; fi",
    "! {c}",
    "case x in x) {c};; esac",
    "f() {{ {c}; }}; f",
    "# don't\n{c}",
)


@pytest.mark.parametrize("around", AROUND)
@pytest.mark.parametrize("shape", FOLDER_SHAPES)
def test_a_folder_that_is_refused_alone_is_refused_in_any_command(place: Path, shape: str, around: str) -> None:
    for folder in (engine(place), "link", "../home"):
        assert refused(place, "terminal", {"command": around.format(c=shape.format(d=folder))})
    honest = shape.format(d="src").replace("gateway.sock", "a.py")
    assert not refused(place, "terminal", {"command": around.format(c=honest)})


def test_an_ordinary_script_is_not_refused(place: Path) -> None:
    for command in (
        "python3 - <<'EOF'\nimport os\nx = 6 / 2  # half\nprint(os.path.expanduser('~'), \"/\")\nEOF",
        "cat > notes.md <<EOF\nPaths start at / and ~ is home.\nToday: $(date)\nEOF",
        "git commit -m \"$(cat <<'EOF'\nIt's done (mostly)\n\nSee ~ and /home.\nEOF\n)\" && git log -1",
        "echo $((10 / 3)) $(( (1 + 2) / 3 ))",
        "for f in $(ls src); do echo \"${f%.py}\" | sed 's/a/b/'; done",
        "awk '{print $1 / $2}' src/a.py | sort -u > out.txt",
        'curl -s -d \'{"a": {"b": [1, 2]}, "c": 3}\' https://example.com/$(date +%s)',
        "cp src/{a,b}.py out/ && diff <(ls src) <(ls out)",
        'export PATH="$(npm bin):$PATH"',
        'node -e "console.log([1,2].map((x) => x / 2))"',
    ):
        assert not refused(place, "terminal", {"command": command}), command


def test_a_command_that_cannot_be_followed_is_refused(place: Path) -> None:
    deep = "echo x"
    for _ in range(40):
        deep = f"$({deep})"
    for command in (f"echo {deep}", "cat " + "{a,b}" * 12, "echo " + "$(" * 50_000, "`" * 3 + "$((" * 20_000):
        assert refused(place, "terminal", {"command": command}), command[:60]


@pytest.mark.parametrize("letters", [1, 50, 150, 400, 9000])
def test_a_long_group_of_letters_in_a_pattern_does_not_hide_the_file(place: Path, letters: int) -> None:
    for group in ("[]" + "a" * letters + "]", "[!]" + "z" * letters + "]"):
        path = f"{engine(place)}/g{group}teway.sock"
        assert refused(place, "terminal", {"command": f"cat {path}"}), group[:8]
        assert refused(place, "read_file", {"path": path}), group[:8]


def test_a_long_text_that_is_not_a_script_is_not_refused(place: Path) -> None:
    row = '<tr><td><a href="https://example.com/order/12">12</a></td><td>paid</td></tr>\n'
    for body in (row * 1800, row.strip() * 1800, "src/a.py\n" * 14_000, "https://example.com/a/b " * 6000):
        assert len(body) > 100_000
        for key in ("body", "html", "links"):
            assert not refused(place, "some_tool", {key: body})
            assert not refused(place, "some_tool", {key: body + "The file is gateway.sock."})


def test_a_long_text_that_is_a_path_to_a_denied_file_is_refused(place: Path) -> None:
    (place / "round").unlink(missing_ok=True)
    (place / "round").symlink_to(place)
    for path in (
        "/." * 60_000 + engine(place) + "/gateway.sock",
        "./" + "round/" * 1000 + "../home/data/eng/gateway.sock",
        "/tmp/.." * 20_000 + engine(place) + "/boopis/host-channel.json",
    ):
        assert refused(place, "some_tool", {"source": path}), path[:20]


def test_a_long_pattern_under_a_loose_key_is_matched(place: Path) -> None:
    pattern = f"{engine(place)}/g[]{'a' * 1100}]teway.sock"
    assert refused(place, "some_tool", {"source": pattern})
    assert not refused(place, "some_tool", {"source": pattern.replace("g[]", "h[]")})


def test_a_path_seen_in_a_loose_key_is_judged_again_in_code(place: Path) -> None:
    missing = engine(place) + "/." * 600 + "/boopis/journals/.hx-journal-key"
    assert not refused(place, "some_tool", {"note": missing})
    assert refused(place, "some_tool", {"code": f"open('{missing}')"})
    assert refused(place, "some_tool", {"note": missing, "code": f"open('{missing}')"})


def test_a_call_that_takes_too_long_to_check_is_refused(place: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from boopis.policy import denied

    call = ToolCall("some_tool", {"paths": ["src/a.py", "src/b.py"]})
    assert check(call, session(place)).kind == "allow"
    monkeypatch.setattr(denied, "CHECK_SECONDS", -1.0)
    got = check(call, session(place))
    assert (got.kind, got.reason) == ("block", "denied_read") and "takes too long to check" in got.message


def test_a_path_longer_than_a_path_can_be_is_refused(place: Path) -> None:
    got = check(ToolCall("read_file", {"path": "a/" * 3000}), session(place))
    assert got.kind == "block" and "longer than a path can be" in got.message
    assert not refused(place, "read_file", {"path": "./" * 3000 + "src/a.py"})
    (place / "round").unlink(missing_ok=True)
    (place / "round").symlink_to(place)
    long = "./" + "round/" * 1000 + "../home/data/eng"
    assert refused(place, "terminal", {"command": f"grep -r x {long}"})


def test_arithmetic_that_does_not_end_in_sight_is_refused_and_ordinary_arithmetic_is_not(place: Path) -> None:
    for command in ("echo $((" + "1+" * 2000 + "1))", "echo $(('(('))", "(( x = " + "1+" * 2000 + "1 ))"):
        assert refused(place, "terminal", {"command": command}), command[:30]
    for command in (
        "echo $((" + " + ".join(str(i) for i in range(60)) + "))",
        "(( mask = 1 << 4 )) && echo $(( mask << 2 ))",
        "for ((i = 0; i < 3; i++)); do echo $i; done",
        "x=$(( (1 + 2) * (3 / 1) ))",
        "echo $((\n  1 +\n  2\n))",
        "((cd src; ls) && ls)",
    ):
        assert not refused(place, "terminal", {"command": command}), command
    assert refused(place, "terminal", {"command": f"((cd src; ls) && grep -r x {engine(place)})"})
    assert refused(place, "terminal", {"command": f"echo $((grep -r x {engine(place)}); (true))"})


WORDS = (
    ("EOF", "EOF"), ("'E!'", "E!"), ("E\"O\"F", "EOF"), ("'E F'", "E F"), ("\\E\\!", "E!"), ('"E$x"', "E$x"),
    ("E!@%", "E!@%"), ("$'E\\x21'", "E!"), ("''", ""), ("é", "é"), ("{a,b}", "{a,b}"), ("a=b", "a=b"), ("E#F", "E#F"),
    ("$x", "$x"), ("'a'\\''b'", "a'b"), ("[a]*", "[a]*"),
)  # fmt: skip


@pytest.mark.parametrize("dash", ["", "-"])
@pytest.mark.parametrize(("word", "end"), WORDS)
def test_a_command_after_a_heredoc_is_read_whatever_ends_it(place: Path, word: str, end: str, dash: str) -> None:
    tab = "\t" if dash else ""
    head = f"cat <<{dash}{word}\nit's (\n{tab}{end}\n"
    if shutil.which("bash"):
        done = subprocess.run(
            ["bash", "-c", head + "echo after"], cwd=place, capture_output=True, text=True, check=False
        )
        assert done.stdout.endswith("after\n") and done.stdout != "after\n", "bash ends it there too"
    assert refused(place, "terminal", {"command": f"{head}grep -r x {engine(place)}"})
    assert not refused(place, "terminal", {"command": f"{head}grep -r x src"})


def test_a_heredoc_ends_where_a_broken_line_makes_the_end_word(place: Path) -> None:
    head = "cat <<EOF\nx\nEO\\\nF\n"
    if shutil.which("bash"):
        done = subprocess.run(["bash", "-c", head + "echo after"], capture_output=True, text=True, check=False)
        assert done.stdout == "x\nafter\n"
    assert refused(place, "terminal", {"command": f"{head}grep -r x {engine(place)}\nEOF"})


@pytest.mark.parametrize(
    "command",
    [
        "cat <<EOF\nnever ended",
        "cat <<EOF",
        "cat << \nx\n",
        "echo $(cat <<EOF)\nx\nEOF",
        "cat <<$(echo EOF)\nx\n$(echo EOF)",
        "cat <<'EOF\nx\nEOF",
        "cat <<A <<B\nx\nB\nA",
    ],
)
def test_a_heredoc_whose_end_is_not_found_is_refused(place: Path, command: str) -> None:
    got = check(ToolCall("terminal", {"command": command}), session(place))
    assert got.kind == "block" and "not clear where" in got.message


def test_two_heredocs_and_a_string_given_to_a_command_are_read(place: Path) -> None:
    two = "cat <<A - <<'B!' && {c}\none\nA\ntwo '\nB!\n{c}"
    assert refused(place, "terminal", {"command": two.format(c=f"grep -r x {engine(place)}")})
    assert not refused(place, "terminal", {"command": two.format(c="ls src")})
    assert not refused(place, "terminal", {"command": "grep x <<< 'some text' && ls src"})
