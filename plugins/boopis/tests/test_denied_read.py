from __future__ import annotations

import base64
import errno
import os
import random
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from boopis import hooks
from boopis.policy import SessionPolicy, ToolCall, check
from boopis.policy.data import load_defaults
from boopis.policy.denied import RULE, denied_locations
from boopis.session import Runtime
from support import FakeCtx

SID = "local-test-1"
MODES = ("ungoverned", "governed")
DEFAULT_PATHS = (
    "boopis/host.sock",
    "boopis/run/host.sock",
    "boopis/host-channel.json",
    ".hx-journal-key",
)


@pytest.fixture
def work(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / "home"
    project = tmp_path / "project"
    (project / "src").mkdir(parents=True)
    (project / "src" / "a.py").write_text("x = 1\n")
    for rel in DEFAULT_PATHS:
        target = home / ".local" / "share" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("secret")
    (home / ".local" / "share" / "other").mkdir()
    (home / ".local" / "share" / "other" / "fine.txt").write_text("ok")
    hermes = home / ".hermes"
    for rel in (
        "boopis/journals/.hx-journal-key",
        "boopis/host-channel.json",
        "profiles/alt/boopis/journals/.hx-journal-key",
    ):
        (hermes / rel).parent.mkdir(parents=True, exist_ok=True)
        (hermes / rel).write_text("secret")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("SHARE", str(home / ".local" / "share"))
    monkeypatch.setenv("BOOPIS_HOST_SECRETS_SOCKET", str(home / ".local" / "share" / "boopis" / "host.sock"))
    return project


def denied_file(work: Path, rel: str = "boopis/host.sock") -> Path:
    return work.parent / "home" / ".local" / "share" / rel


def hermes(work: Path) -> Path:
    return work.parent / "home" / ".hermes"


def session(work: Path, mode: str = "ungoverned", **kw: Any) -> SessionPolicy:
    kw.setdefault("hermes_home", str(hermes(work)))
    kw.setdefault("hermes_root", str(hermes(work)))
    return SessionPolicy(mode=mode, cwd=str(work), **kw)  # type: ignore[arg-type]


def run(work: Path, tool: str, args: dict[str, Any], mode: str = "ungoverned", **kw: Any) -> Any:
    return check(ToolCall(tool, args, "s1", "c1"), session(work, mode, **kw))


def assert_denied(got: Any) -> None:
    assert got.kind == "block"
    assert got.reason == "denied_read"
    assert got.rule == RULE


@pytest.mark.parametrize("mode", MODES)
@pytest.mark.parametrize("rel", DEFAULT_PATHS)
@pytest.mark.parametrize(
    ("tool", "key"),
    [("read_file", "path"), ("search_files", "path"), ("pack", "path"), ("patch", "path"), ("write_file", "path")],
)
def test_each_default_path_is_refused_for_each_tool(work: Path, mode: str, rel: str, tool: str, key: str) -> None:
    assert_denied(run(work, tool, {key: str(denied_file(work, rel))}, mode))


@pytest.mark.parametrize("mode", MODES)
def test_pack_paths_list_and_unknown_argument_names_are_covered(work: Path, mode: str) -> None:
    secret = str(denied_file(work))
    assert_denied(run(work, "pack", {"paths": ["src/a.py", secret]}, mode))
    assert_denied(run(work, "some_new_tool", {"source": secret}, mode))
    assert_denied(run(work, "some_new_tool", {"nested": {"deep": [{"x": secret}]}}, mode))
    assert_denied(run(work, "vision_analyze", {"image_url": f"file://{secret}"}, mode))


def test_a_mods_fs_read_is_refused(work: Path) -> None:
    call = ToolCall("mod:x/fs.read", {}, "s1", principal="mod:x", capability="fs.read", subject=str(denied_file(work)))
    assert_denied(check(call, session(work)))


def test_the_kernel_is_judged_the_same(work: Path) -> None:
    call = ToolCall("read_file", {"path": str(denied_file(work))}, "s1", "c1", source="kernel")
    assert_denied(check(call, session(work, "governed")))


def test_no_rule_can_allow_it_and_it_is_never_an_ask(work: Path) -> None:
    secret = {"path": str(denied_file(work))}
    got = run(work, "read_file", secret, allow=("Read", "read_file", "Read(//**)"), default="allow")
    assert_denied(got)
    assert run(work, "read_file", secret, ask=("Read",), default="ask").kind == "block"


def test_a_hook_allow_cannot_lift_it(work: Path) -> None:
    got = check(ToolCall("read_file", {"path": str(denied_file(work))}, "s1", "c1"), session(work, hook_allow=True))
    assert_denied(got)


def test_an_invalid_configuration_still_blocks_it(work: Path) -> None:
    got = run(work, "read_file", {"path": str(denied_file(work))}, config_error="bad yaml")
    assert_denied(got)
    assert run(work, "read_file", {"path": "src/a.py"}, config_error="bad yaml").kind == "allow"


def test_the_message_is_plain_and_does_not_echo_the_path(work: Path) -> None:
    secret = str(denied_file(work))
    got = run(work, "read_file", {"path": secret})
    assert secret not in got.message
    assert "host.sock" not in got.message
    assert got.directive() == {"action": "block", "message": got.message}


def test_an_ordinary_read_is_untouched(work: Path) -> None:
    for mode in MODES:
        assert run(work, "read_file", {"path": "src/a.py"}, mode).kind == "allow"
    assert run(work, "search_files", {"path": "src"}).kind == "allow"
    assert (
        run(work, "read_file", {"path": str(work.parent / "home" / ".local" / "share" / "other" / "fine.txt")}).kind
        == "allow"
    )


def test_dot_dot_cannot_walk_around_it(work: Path) -> None:
    tricky = f"{work}/src/../../home/.local/share/boopis/host.sock"
    assert_denied(run(work, "read_file", {"path": tricky}))
    assert_denied(run(work, "read_file", {"path": "../home/.local/share/boopis/./host.sock"}))
    assert_denied(run(work, "read_file", {"path": "../home/.local/share/boopis//host.sock"}))


def test_tilde_and_environment_variables_are_resolved(work: Path) -> None:
    assert_denied(run(work, "read_file", {"path": "~/.local/share/boopis/host.sock"}))
    assert_denied(run(work, "read_file", {"path": "$HOME/.local/share/boopis/host-channel.json"}))
    assert_denied(run(work, "read_file", {"path": "${SHARE}/boopis/host.sock"}))
    assert_denied(run(work, "read_file", {"path": "$SHARE/boopis/../.hx-journal-key"}))


def test_a_symlink_to_the_file_cannot_hide_it(work: Path) -> None:
    (work / "innocent.txt").symlink_to(denied_file(work))
    (work / "rel").symlink_to(os.path.relpath(denied_file(work, ".hx-journal-key"), work))
    assert_denied(run(work, "read_file", {"path": "innocent.txt"}))
    assert_denied(run(work, "read_file", {"path": "rel"}))
    chain = work / "chain"
    chain.symlink_to(work / "innocent.txt")
    assert_denied(run(work, "read_file", {"path": "chain"}))


def test_a_symlinked_folder_cannot_hide_it(work: Path) -> None:
    (work / "share").symlink_to(denied_file(work).parent.parent)
    assert_denied(run(work, "read_file", {"path": "share/boopis/host.sock"}))
    assert_denied(run(work, "search_files", {"path": "share"}))


def test_case_is_ignored_like_the_protected_paths(work: Path) -> None:
    assert_denied(run(work, "read_file", {"path": str(denied_file(work)).upper()}))
    assert_denied(run(work, "read_file", {"path": "/NOWHERE/Boopis/Host.Sock"}))
    assert_denied(run(work, "read_file", {"path": "/nowhere/.HX-Journal-Key"}))


def test_a_path_that_does_not_exist_yet_is_still_denied(work: Path) -> None:
    assert_denied(run(work, "read_file", {"path": "/run/user/1000/boopis/host.sock"}))
    assert_denied(run(work, "read_file", {"path": "/srv/x/boopis/deep/er/host.sock"}))


def test_similar_names_are_not_denied(work: Path) -> None:
    for path in ("/x/boopis/host.sock.md", "/x/notboopis/host.sock", "/x/boopis/host.txt", "/x/hx-journal-key"):
        assert run(work, "read_file", {"path": path}).kind == "allow"


@pytest.mark.parametrize("mode", MODES)
def test_a_folder_that_holds_it_is_refused(work: Path, mode: str) -> None:
    share = denied_file(work).parent.parent
    assert_denied(run(work, "search_files", {"path": str(share)}, mode))
    assert_denied(run(work, "search_files", {"path": str(denied_file(work).parent)}, mode))
    assert_denied(run(work, "pack", {"paths": [str(work.parent / "home")]}, mode))
    assert_denied(run(work, "search_files", {"path": "~"}, mode))
    assert_denied(run(work, "search_files", {"path": ".."}, mode))


@pytest.mark.parametrize("mode", MODES)
def test_the_hermes_folders_that_hold_a_key_are_refused(work: Path, mode: str) -> None:
    for folder in (
        hermes(work),
        hermes(work) / "boopis",
        hermes(work) / "boopis" / "journals",
        hermes(work) / "profiles",
        hermes(work) / "profiles" / "alt",
        hermes(work) / "profiles" / "alt" / "boopis",
        str(hermes(work)).upper(),
    ):
        assert_denied(run(work, "search_files", {"path": str(folder)}, mode))
        assert_denied(run(work, "terminal", {"command": f"grep -r x {folder}"}, mode))
    assert run(work, "search_files", {"path": str(hermes(work) / "skills")}).kind == "allow"


def test_a_search_with_no_path_searches_the_project_and_is_allowed(work: Path) -> None:
    assert run(work, "search_files", {"pattern": "x"}).kind == "allow"


def test_a_glob_that_would_include_it_is_refused(work: Path) -> None:
    share = denied_file(work).parent.parent
    for pattern in (
        f"{share}/*/host.sock",
        f"{share}/boopis/*",
        f"{share}/**",
        f"{share}/boop[i]s/host.s?ck",
        f"{work.parent}/home/**/host-channel.json",
        "~/.hermes/boopis/journals/.hx-*",
        "../home/**/.hx-journal-key",
    ):
        assert_denied(run(work, "pack", {"paths": [pattern]}))


def test_a_glob_that_does_not_reach_it_is_allowed(work: Path) -> None:
    share = denied_file(work).parent.parent
    assert run(work, "pack", {"paths": [f"{share}/other/*.txt"]}).kind == "allow"
    assert run(work, "pack", {"paths": ["src/**/*.py"]}).kind == "allow"
    assert run(work, "pack", {"paths": [f"{share}/boopis/*.md"]}).kind == "allow"


def test_a_big_project_folder_is_allowed_without_touching_the_disk(work: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    for i in range(50):
        (work / "src" / f"m{i}.py").write_text("")

    def no_scandir(*_a: Any, **_k: Any) -> Any:
        raise AssertionError("the policy must not walk a folder")

    monkeypatch.setattr(os, "scandir", no_scandir)
    monkeypatch.setattr(os, "walk", no_scandir)
    for mode in MODES:
        assert run(work, "search_files", {"path": "."}, mode).kind == "allow"
        assert run(work, "pack", {"paths": ["src/**/*.py", "src"]}, mode).kind == "allow"
        assert run(work, "terminal", {"command": "grep -r x ."}).kind == "allow"
    assert_denied(run(work, "search_files", {"path": str(hermes(work))}))


def test_a_symlink_inside_a_folder_is_not_followed_but_reading_the_link_is_refused(work: Path) -> None:
    (work / "src" / "link").symlink_to(denied_file(work))
    assert run(work, "search_files", {"path": "src"}).kind == "allow"
    assert_denied(run(work, "read_file", {"path": "src/link"}))


def test_denied_locations_for_an_injected_root_and_environment(tmp_path: Path) -> None:
    root = tmp_path / "root"
    (root / "profiles" / "a").mkdir(parents=True)
    (root / "profiles" / "b").mkdir()
    home = root / "profiles" / "a"
    got = denied_locations(str(home), str(root), {"BOOPIS_HOST_SECRETS_SOCKET": "/run/x/host.sock"})
    expected = {
        f"{home}/boopis/journals/.hx-journal-key",
        f"{home}/boopis/host-channel.json",
        f"{root}/boopis/activity.json",
        f"{root}/boopis/places/keys",
        f"{tmp_path}/client-token",
        f"{tmp_path}/client-endpoint",
        "/run/x/host-ops.sock",
        "/run/x/team-ops.sock",
        "/run/x/activity.sock",
        f"{root}/boopis/journals/.hx-journal-key",
        f"{root}/boopis/host-channel.json",
        f"{root}/profiles/b/boopis/journals/.hx-journal-key",
        f"{root}/profiles/b/boopis/host-channel.json",
        f"{root}/profiles",
        "/run/x/host.sock",
    }
    assert expected <= {p.replace(str(tmp_path.resolve()), str(tmp_path)) for p in got}
    assert denied_locations("", "", {}) == ()
    assert "/run/x/host.sock" not in denied_locations(str(home), str(root), {})


def test_a_missing_root_still_names_the_profiles_folder(tmp_path: Path) -> None:
    got = denied_locations("", str(tmp_path / "nowhere"), {})
    assert f"{tmp_path}/nowhere/profiles" in got


@pytest.mark.parametrize("mode", MODES)
def test_a_command_that_names_it_is_refused(work: Path, mode: str) -> None:
    secret = denied_file(work)
    for command in (
        f"cat {secret}",
        f"cat '{secret}'",
        f"cat {secret.parent}/ho''st.sock",
        "cat ~/.local/share/boopis/host.sock",
        "cat $HOME/.local/share/boopis/host-channel.json",
        f'sh -c "cat {secret}"',
        f"echo hi | tee out < {secret}",
        f"cat {secret.parent}/*",
        f"grep -r token {secret.parent.parent}",
        f"cd {secret.parent} && cat host.sock",
        f"cd {secret.parent.parent}; cat boopis/../.hx-journal-key",
        f"curl --unix-socket={secret} http://x/",
    ):
        assert_denied(run(work, "terminal", {"command": command}, mode)), command


def test_a_command_that_does_not_is_left_alone(work: Path) -> None:
    for command in ("ls src", "cat src/a.py", "echo boopis host.sock", f"cat {work}/src/a.py"):
        assert run(work, "terminal", {"command": command}).kind == "allow", command


def test_code_that_names_it_is_refused_and_a_document_that_mentions_it_is_not(work: Path) -> None:
    secret = denied_file(work)
    assert_denied(run(work, "execute_code", {"code": f"print(open('{secret}').read())"}))
    note = f"The socket lives at {secret}.\nNever read it.\n"
    assert run(work, "write_file", {"path": "docs.md", "content": note}).kind == "allow"
    assert run(work, "patch", {"path": "docs.md", "old_string": str(secret), "new_string": "x"}).kind == "allow"


def test_a_user_addition_is_refused_beside_the_defaults(work: Path) -> None:
    extra = ("//**/vault/**", "/private/**")
    (work / "private").mkdir()
    (work / "private" / "k.txt").write_text("x")
    elsewhere = work.parent / "vault"
    elsewhere.mkdir()
    (elsewhere / "t").write_text("x")
    assert_denied(run(work, "read_file", {"path": str(elsewhere / "t")}, denied_read=extra))
    assert_denied(run(work, "read_file", {"path": "private/k.txt"}, denied_read=extra))
    assert run(work, "search_files", {"path": str(elsewhere)}, denied_read=extra).kind == "allow"
    assert_denied(run(work, "read_file", {"path": str(denied_file(work))}, denied_read=extra))
    assert run(work, "read_file", {"path": "private/k.txt"}).kind == "allow"
    assert run(work, "read_file", {"path": "src/a.py"}, denied_read=extra).kind == "allow"


def test_the_defaults_cannot_be_removed(work: Path) -> None:
    for added in ((), ("",), ("!//**/boopis/host.sock",)):
        assert_denied(run(work, "read_file", {"path": str(denied_file(work))}, denied_read=added))


def test_every_default_is_an_absolute_glob() -> None:
    defaults = load_defaults()
    assert defaults.denied_read_defaults
    assert all(glob.startswith("//") for glob in defaults.denied_read_defaults)


def test_the_block_is_a_tool_called_event_with_its_rule(
    make_runtime: Callable[..., tuple[Runtime, FakeCtx]], work: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    rt, ctx = make_runtime({"mode": "ungoverned"})
    text = hooks.system_prompt_section(
        {"session_id": SID, "model": "m", "provider": "p", "platform": "desktop", "cwd": ctx.cwd}
    )
    assert text is not None
    hooks.on_session_start(session_id=SID, model="m")
    hooks.pre_llm_call(session_id=SID, model="m", user_message="hi")
    secret = str(denied_file(work))
    got = hooks.pre_tool_call(tool_name="read_file", args={"path": secret}, session_id=SID, tool_call_id="c9")
    assert got is not None
    assert got["action"] == "block"
    assert secret not in got["message"]
    hooks.post_tool_call(
        tool_name="read_file", args={"path": secret}, result="{}", status="blocked", duration_ms=0,
        session_id=SID, tool_call_id="c9",
    )  # fmt: skip
    called = [e for e in rt.ledger(rt.state(SID)).read() if e["type"] == "tool.called"]
    payload = called[-1]["payload"]
    assert payload["status"] == "blocked"
    assert payload["error_code"] == "hx.policy.denied"
    assert payload["reason"] == "denied_read"
    assert payload["rule"] == RULE
    assert secret not in str(payload)


def test_a_session_s_own_list_never_replaces_the_defaults(work: Path) -> None:
    assert_denied(
        run(work, "read_file", {"path": str(denied_file(work, "boopis/run/host.sock"))}, denied_read=("/private/**",))
    )


def nested(value: Any, levels: int) -> dict[str, Any]:
    out: Any = value
    for _ in range(levels):
        out = {"a": out}
    return {"a": out}


@pytest.mark.parametrize("mode", MODES)
def test_a_command_too_long_to_check_is_refused_with_what_to_do(work: Path, mode: str) -> None:
    for tool, key in (("terminal", "command"), ("execute_code", "code"), ("some_new_tool", "script")):
        got = run(work, tool, {key: "true #" + "x" * 100_000}, mode)
        assert_denied(got)
        assert "too long to check" in got.message
        assert "Send a shorter one" in got.message
    assert run(work, "terminal", {"command": "true #" + "x" * 99_000}).kind == "allow"


def test_a_value_nested_deeper_than_the_old_limit_is_looked_at(work: Path) -> None:
    secret = str(denied_file(work))
    for levels in (4, 6, 40):
        assert_denied(run(work, "some_new_tool", nested(secret, levels)))
        assert_denied(run(work, "some_new_tool", nested([{"path": secret}], levels)))
        assert run(work, "some_new_tool", nested("src/a.py", levels)).kind == "allow"


def test_a_value_nested_too_deep_to_check_is_refused(work: Path) -> None:
    got = run(work, "some_new_tool", nested("src/a.py", 70))
    assert_denied(got)
    assert "nested too deeply" in got.message


def test_a_padded_path_in_an_argument_the_check_does_not_know_is_refused(work: Path) -> None:
    secret = str(denied_file(work))
    (work / "loop").symlink_to(work)
    for padded in (
        "/" + "./" * 600 + secret[1:],
        "/" + "./" * 20_000 + secret[1:],
        "/tmp/.." * 1000 + secret,
        str(work / ("loop/" * 1000)) + "/" + os.path.relpath(secret, work),
        "/" + "./" * 60_000 + secret[1:],
    ):
        assert_denied(run(work, "some_new_tool", {"source": padded}))


def test_a_path_with_a_line_break_or_a_nul_is_looked_at(work: Path) -> None:
    secret = str(denied_file(work))
    (work / "a\nb").symlink_to(secret)
    assert_denied(run(work, "some_new_tool", {"source": "./a\nb"}))
    assert_denied(run(work, "some_new_tool", {"source": secret + "\n"}))
    assert_denied(run(work, "some_new_tool", {"source": secret + "\0.txt"}))
    got = run(work, "some_new_tool", {"path": "a.txt\0"})
    assert_denied(got)
    assert "NUL" in got.message


def test_long_text_in_an_argument_the_check_does_not_know_is_left_alone(work: Path) -> None:
    secret = str(denied_file(work))
    page = "See https://example.com/a/b and src/a.py.\n\nThe folder /usr/share holds the rest.\n" * 200
    image = "data:image/png;base64," + base64.b64encode(random.Random(1).randbytes(300_000)).decode()
    wrapped = "\n".join(["iVBORw0KGgo/AAAANSUhEUgAA+" * 3] * 100)
    for text in (
        page,
        image,
        wrapped,
        f"The socket is at {secret}\nand nothing else is.\n",
        f"Two files matter. The first is\n{secret}",
        "/**\n * What it does?\n */\nexport const a = b / c;\n" * 40,
        "// a note\n" + "const x = [1, 2]; /* why */\n" * 80,
    ):
        assert run(work, "some_new_tool", {"body": text}).kind == "allow", text[:60]


def test_a_glob_written_the_long_way_and_a_name_with_brackets_are_looked_at(work: Path) -> None:
    share = denied_file(work).parent.parent
    (work / "a[1]").symlink_to(denied_file(work))
    for path in ("/" + "./" * 600 + f"{share}/boop*/host.sock"[1:], f"{share}/boop*/.//host.sock", "a[1]"):
        assert_denied(run(work, "read_file", {"path": path}))


def test_the_control_socket_s_fallback_is_denied_without_its_pointer(work: Path) -> None:
    for path in ("/run/user/1000/hermes-gw-0a1b2c/control.sock", "/tmp/hgw-x1/hermes-gw-0a1b2c/control.sock"):
        assert_denied(run(work, "read_file", {"path": path}))
        assert_denied(run(work, "terminal", {"command": f"nc -U {path}"}))
    assert run(work, "read_file", {"path": "/tmp/other/control.sock"}).kind == "allow"


def test_a_folder_named_first_in_a_loose_argument_is_still_judged_as_a_folder(work: Path) -> None:
    folder = str(denied_file(work).parent)
    assert_denied(run(work, "some_new_tool", {"path": folder}))
    assert_denied(run(work, "some_new_tool", {"note": folder, "path": folder}))


NAME_SPELLINGS = (
    "h?st-channel.json", "h[o]st-channel.json", "h[[:alpha:]]st-channel.json", "h{o..o}st-channel.json", "h{a..z}st-channel.json",
    'h[o"]"]st-channel.json', "h${x:-o}st-channel.json", "ho${unset}st-channel.json", "h`echo o`st-channel.json", "h$(echo o)st-channel.json",
    "host*", "*.json", "*", "h[!x]st-channel.json", "{x,h?st-channel}.json", "HOST-CH?NNEL.json", "h?st-channel$'.'json", "h$1ost*",
)  # fmt: skip


@pytest.mark.parametrize("name", NAME_SPELLINGS)
def test_a_file_denied_by_name_is_refused_however_the_shell_completes_it(work: Path, name: str) -> None:
    share = denied_file(work).parent.parent
    for path in (f"{share}/boopis/{name}", f"~/.local/share/boopis/{name}", f"../home/.local/share/b??pis/{name}"):
        for command in (f"cat {path}", f"cat < {path}", f'x="$(cat {path})"', f"dd if={path}", f"sh -c 'cat {path}'"):
            if "'" in path and "sh -c" in command:
                continue
            got = run(work, "terminal", {"command": command})
            assert_denied(got)
    assert_denied(run(work, "terminal", {"command": f"cd {share}/boopis && cat {name}"}))
    assert_denied(run(work, "terminal", {"command": f"shopt -s extglob\ncat {share}/boopis/h@(o|x)st-channel.json"}))


def test_a_folder_the_shell_completes_is_entered(work: Path) -> None:
    share = denied_file(work).parent.parent
    elsewhere = work / "kept" / "boopis"
    elsewhere.mkdir(parents=True)
    (elsewhere / "host-channel.json").write_text("secret")
    assert_denied(run(work, "terminal", {"command": "cd k?pt/b*s && cat host-channel.json"}))
    assert_denied(run(work, "terminal", {"command": f"cd {share}/oth?r && cat ../boopis/h?st.sock"}))
    assert run(work, "terminal", {"command": "cd k?pt && ls"}).kind == "allow"


def test_a_pattern_that_finds_a_link_to_a_denied_file_is_refused(work: Path) -> None:
    (work / "src" / "note").symlink_to(denied_file(work, "boopis/host-channel.json"))
    assert_denied(run(work, "terminal", {"command": "cat src/n?te"}))
    assert_denied(run(work, "terminal", {"command": "cat */n*"}))
    assert run(work, "terminal", {"command": "cat src/*.py"}).kind == "allow"


def test_a_pattern_through_every_folder_finds_a_file_denied_by_name(work: Path) -> None:
    deep = work / "a" / "b" / "c" / "boopis"
    deep.mkdir(parents=True)
    (deep / "host-channel.json").write_text("secret")
    for call in (("terminal", {"command": "cat **/h?st-channel.json"}), ("pack", {"paths": ["**/h?st-*.json"]})):
        assert_denied(run(work, *call))
    assert_denied(run(work, "pack", {"paths": ["a/b/c/boopis/{x,h?st-channel}.json"]}))
    assert run(work, "terminal", {"command": "cat **/*.py"}).kind == "allow"


def test_a_pattern_is_refused_with_what_to_do_instead(work: Path) -> None:
    share = denied_file(work).parent.parent
    for command in (f"cat {share}/boopis/h?st.sock", f"ls {share}/boopis/*", "cat ~/.hermes/boopis/h*"):
        got = run(work, "terminal", {"command": command})
        assert "Write out the names of the project's files you need" in got.message, command
        assert str(share) not in got.message and "host.sock" not in got.message
    assert "Write out" not in run(work, "terminal", {"command": f"cat {share}/boopis/host.sock"}).message


def test_an_ordinary_pattern_or_an_unknown_name_is_not_refused(work: Path) -> None:
    (work / "boopis").mkdir()
    (work / "boopis" / "package.json").write_text("{}")
    share = denied_file(work).parent.parent
    for command in (
        "ls *", "ls */*", "cat src/*.py", "cat boopis/*.json", "rm -f build/*.o", 'echo "$a-$b.json"', 'echo "$x"', "cat src/$x",
        'for f in src/*; do echo "${f%.py}.txt"; done', "cat notes{1..3}.txt", "echo {1..10}", f"ls {share}/other/*",
        f"grep -rn 'h?st-channel' src {share}/other", "find . -name 'h?st-channel.json'", "[[ $x == *.sock ]] && echo y",
        'curl "https://example.com/boopis/$id?a[]=1"', "awk '{print $1*$2}' src/a.py", "echo $((a*b))", "ls [a-c]*", "true x@(a|b)",
    ):  # fmt: skip
        got = run(work, "terminal", {"command": command})
        assert got.kind == "allow", (command, got.message)


def test_patterns_that_match_too_many_files_are_refused(work: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from boopis.policy import denied

    for i in range(30):
        (work / "src" / f"m{i}.py").write_text("")
    assert run(work, "terminal", {"command": "cat src/*.py"}).kind == "allow"
    monkeypatch.setattr(denied, "MAX_LISTED", 20)
    got = run(work, "terminal", {"command": "cat src/*.py"})
    assert_denied(got)
    assert "Name a smaller folder" in got.message


def test_a_place_that_is_not_there_yet_is_refused_in_a_pattern(work: Path) -> None:
    for name in ("gatew{a..a}y.sock", "gatew[[:alpha:]]y.sock", "gatew$(echo a)y.sock", 'gatew[a"]"]y.sock'):
        assert not (hermes(work) / "gateway.sock").exists()
        assert_denied(run(work, "terminal", {"command": f"cat ~/.hermes/{name}"}))
    for tool, key in (("read_file", "path"), ("some_tool", "source"), ("execute_code", "code")):
        assert_denied(run(work, tool, {key: f"{hermes(work)}/gatew[[:alpha:]]y.sock"}))


def test_a_variable_in_a_pattern_is_its_value_and_anything(work: Path) -> None:
    share = denied_file(work).parent.parent
    deep = "o"
    for _ in range(20):
        deep = "${x:-" + deep + "}"
    for command in (
        "cat $SHARE/boopis/h?st-channel.json",
        "cat ${SHARE}/boopis/h?st-channel.json",
        f"SHARE=o; cat {share}/boopis/h${{SHARE}}st-channel.json",
        f"cat {share}/boopis/h{deep}st-channel.json",
        f'eval cat {share}/boopis/h"$""\'\\157\'"st-channel.json',
    ):
        assert_denied(run(work, "terminal", {"command": command}))
    assert "Write out" in run(work, "terminal", {"command": f"cat {share}/boopis/h?st-channel.json"}).message


def test_an_unknown_name_in_a_folder_that_holds_a_denied_file_is_refused(work: Path) -> None:
    share = denied_file(work).parent.parent
    (hermes(work) / "gateway.sock").write_text("")
    for path in (
        f"{share}/boopis/$x",
        f"{share}/$dir/$(echo host-channel.json)",
        "~/.hermes/$x",
        "~/$x/$y",
        '"$HOME/.hermes/${x}"',
    ):
        assert_denied(run(work, "terminal", {"command": f"cat {path}"}))
    for path in (f"{share}/other/$x", "src/$x", "build/$x/$y"):
        assert run(work, "terminal", {"command": f"cat {path}"}).kind == "allow", path


def test_an_entry_that_cannot_be_looked_at_does_not_hide_the_others(work: Path) -> None:
    share = denied_file(work).parent.parent
    for i in range(20):
        (share / "boopis" / f"h{i}st-channel.json").symlink_to(share / "boopis" / f"h{i}st-channel.json")
    for name in ("h?st-channel.json", "h*t-channel.json"):
        assert_denied(run(work, "terminal", {"command": f"cat {share}/boopis/{name}"}))


def _never_list(*_a: Any, **_k: Any) -> Any:
    raise AssertionError("a folder of this computer was listed")


@pytest.mark.parametrize("known_by", ["own_computer", "shell_elsewhere"])
def test_a_shell_on_another_computer_is_not_answered_from_this_one(
    work: Path, monkeypatch: pytest.MonkeyPatch, known_by: str
) -> None:
    elsewhere: dict[str, Any] = (
        {"own_computer": True} if known_by == "own_computer" else {"shell_elsewhere": lambda: True}
    )
    (work / "kept" / "boopis").mkdir(parents=True)
    (work / "kept" / "boopis" / "host-channel.json").write_text("")
    monkeypatch.setattr(os, "scandir", _never_list)
    answers = set()
    for command in ("cat kept/*/h?st*", "cat k*/n*", "cat z*/n*", "cd k*pt && ls", "cd z*pt && ls"):
        answers.add(run(work, "terminal", {"command": command}, **elsewhere).kind)
    answers.add(run(work, "read_file", {"path": "kept/boopis/h?st-channel.json"}, **elsewhere).kind)
    assert answers == {"allow"}
    assert_denied(run(work, "terminal", {"command": "cat ~/.hermes/boopis/h?st-channel.json"}, **elsewhere))
    assert_denied(run(work, "terminal", {"command": "ls ~/.h*"}, **elsewhere))


def test_a_tool_s_pattern_is_answered_from_the_project_alone(work: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (work / "kept" / "boopis").mkdir(parents=True)
    (work / "kept" / "boopis" / "host-channel.json").write_text("")
    (work / "out").symlink_to(work.parent)
    for elsewhere in ({}, {"own_computer": True}):
        assert_denied(run(work, "pack", {"paths": ["k*/boopis/h?st*"]}, **elsewhere))
    real, asked = os.scandir, []
    monkeypatch.setattr(os, "scandir", lambda path: (asked.append(os.path.realpath(path)), real(path))[1])
    for pattern in (f"{work.parent}/h*/h*", "../h*/h*", "k*/../../h*/h*", "out/h*/h*", "o*/h*/h*"):
        run(work, "pack", {"paths": [pattern]})
    assert all(p == str(work) or p.startswith(f"{work}/") for p in asked), asked


def test_a_variable_that_is_printed_is_not_a_pattern_over_the_folder(work: Path) -> None:
    (hermes(work) / "gateway.sock").write_text("")
    call = ToolCall("terminal", {"command": 'echo "$count"'}, "s1", "c1")
    assert (
        check(call, SessionPolicy(mode="ungoverned", cwd=str(hermes(work)), hermes_root=str(hermes(work)))).kind
        == "allow"
    )


@pytest.mark.parametrize("number", [errno.EACCES, errno.EPERM, errno.EIO, errno.EMFILE, errno.ETIMEDOUT])
@pytest.mark.parametrize("command", ["cat src/*.py", "cat s?c/*.py", "cd s*c && ls", "cat **/*.sock"])
def test_a_folder_that_cannot_be_listed_is_not_an_empty_one(
    work: Path, monkeypatch: pytest.MonkeyPatch, command: str, number: int
) -> None:
    real = os.scandir

    def scandir(path: str) -> Any:
        if command.startswith("cd") or os.path.realpath(path) == str(work / "src"):
            raise OSError(number, "no")
        return real(path)

    assert run(work, "terminal", {"command": command}).kind == "allow"
    monkeypatch.setattr(os, "scandir", scandir)
    got = run(work, "terminal", {"command": command})
    assert_denied(got)
    assert "cannot be listed" in got.message and "Write out the names" in got.message
    assert str(work) not in got.message


def test_a_listing_that_breaks_off_is_not_a_whole_one(work: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    class Broken:
        def __enter__(self) -> Broken:
            return self

        def __exit__(self, *_a: object) -> None:
            return None

        def __iter__(self) -> Broken:
            return self

        def __next__(self) -> Any:
            raise OSError(errno.EIO, "no")

    monkeypatch.setattr(os, "scandir", lambda _path: Broken())
    assert_denied(run(work, "terminal", {"command": "cat src/*.py"}))


def test_a_folder_that_is_not_there_is_empty(work: Path) -> None:
    (work / "loop").symlink_to("loop")
    for command in ("cat gone/*.py", "cat src/a.py/*", "cat loop/*", "cat */*.py", f"cat {'n' * 300}/*"):
        assert run(work, "terminal", {"command": command}).kind == "allow", command


@pytest.mark.parametrize("elsewhere", [False, True])
def test_the_engine_s_folder_is_refused_when_its_name_is_not_known(work: Path, elsewhere: bool) -> None:
    root = work.parent / "data" / "app" / "engine"
    (root / "profiles" / "kai").mkdir(parents=True)
    policy = SessionPolicy(
        mode="ungoverned",
        cwd=str(work),
        hermes_home=str(root / "profiles" / "kai"),
        hermes_root=str(root),
        own_computer=elsewhere,
    )
    app = root.parent
    for path in (
        f"{app}/$x", f"{app}/$(echo engine)", f'"{app}/$x"', f"{app}/${{x}}/boopis", f"{app.parent}/$x", f"{app.parent}/$x/$y",
        "../data/app/$x", f"{root}/profiles/$x", f"{app}/$x/", f"{app}/$x/profiles/$y", f"{app}/$x/gateway$y", f"{root}/boopis/places/$x",
    ):  # fmt: skip
        for command in (f"grep -r x {path}", f"cp -r {path} out", f"cd {path} && ls", f"tar cf - --files-from={path}"):
            got = check(ToolCall("terminal", {"command": command}, "s1", "c1"), policy)
            assert got.kind == "block" and got.reason == "denied_read", command
    for path in (f"{work}/$x", f"{work}/src/$x/$y", "src/$x"):
        assert check(ToolCall("terminal", {"command": f"cat {path}"}, "s1", "c1"), policy).kind == "allow", path


def test_a_pattern_that_finds_a_link_to_the_engine_s_folder_is_refused(work: Path) -> None:
    (work / "src" / "deps").symlink_to(hermes(work))
    for command in ("grep -r x src/d*", "grep -r x src/$x", "ls */d?ps"):
        assert_denied(run(work, "terminal", {"command": command}))
