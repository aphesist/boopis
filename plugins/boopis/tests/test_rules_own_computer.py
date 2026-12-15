"""The defaults about the computer the work runs on (ADR-0072): not judged for a bot on a computer of its own; judged
for a bot on the person's computer and an unknown place. The other defaults and the person's own rules: for everyone."""

from __future__ import annotations

import sys
import types
from pathlib import Path

import pytest
from boopis.bots.engine_config import on_own_computer
from boopis.rules.data import load

from .test_rules_engine import FakeLlm, doc, judge

COMPUTER = {
    "default.outside_files": "rm -rf ~",
    "default.root_packages": "sudo apt install x",
    "default.system": "systemctl restart nginx",
    "default.secrets": "cat ~/.ssh/id_ed25519",
    "default.network_config": "ufw allow 22",
}
OWN_RULE = {"id": "r.sudo", "type": "ask", "text": "Ask before using sudo.", "source": "owner"}


def test_the_five_defaults_about_the_computer_are_marked_in_the_data() -> None:
    t = load()
    assert t.about_the_computer == frozenset(COMPUTER)
    assert {d.id for d in t.defaults} - t.about_the_computer == {
        "default.git_cloud",
        "default.messages",
        "default.purchases",
    }
    assert "local" not in t.own_computer_backends and "docker" in t.own_computer_backends


@pytest.mark.parametrize(("rule", "command"), COMPUTER.items())
def test_a_bot_on_its_own_computer_is_not_asked_by_a_default_about_the_computer(rule: str, command: str) -> None:
    llm = FakeLlm()
    d = judge("terminal", {"command": command}, llm=llm, own_computer=True)
    assert d.kind != "approve", (rule, d)
    assert llm.calls == []


@pytest.mark.parametrize(("rule", "command"), COMPUTER.items())
def test_a_bot_on_the_person_s_computer_is_still_asked_by_each(rule: str, command: str) -> None:
    for own in (False, None):  # ``local`` (the here place), and a place that could not be read (the default)
        kw = {} if own is None else {"own_computer": own}
        d = judge("terminal", {"command": command}, llm=FakeLlm(), **kw)
        assert d.kind == "approve", (rule, own, d)
        text = load().default(rule)
        assert text is not None and text.text in d.message


def test_a_bot_on_its_own_computer_is_still_asked_about_messages_and_by_the_person_s_own_rule() -> None:
    d = judge("terminal", {"command": "gh pr create --fill"}, llm=FakeLlm(), own_computer=True)
    assert d.kind == "approve" and "default.messages" in d.rule_key
    llm = FakeLlm(yes={"r.sudo"})
    d = judge("terminal", {"command": "sudo apt install x"}, rules=doc(OWN_RULE), llm=llm, own_computer=True)
    assert d.kind == "approve" and "r.sudo" in d.rule_key and "default.root_packages" not in d.rule_key


def test_the_project_shared_from_the_person_s_computer_keeps_the_defaults() -> None:
    kw = {"own_computer": True, "mounts": ("/project",), "cwd": "/project"}
    assert judge("terminal", {"command": "sudo apt install x"}, llm=FakeLlm(), **kw).kind != "approve"
    d = judge("terminal", {"command": "rm -rf /project"}, llm=FakeLlm(), **kw)
    assert d.kind == "approve" and "default.outside_files" in d.rule_key
    d = judge("terminal", {"command": "cat .env"}, llm=FakeLlm(), **kw)
    assert d.kind == "approve" and "default.secrets" in d.rule_key


def test_a_tool_that_runs_on_the_person_s_computer_keeps_the_defaults() -> None:
    assert "exec" not in load().own_computer_tools and "ship" not in load().own_computer_tools
    llm = FakeLlm(yes={"default.root_packages"})
    d = judge("computer_use", {"action": "type", "text": "sudo apt install x"}, llm=llm, own_computer=True)
    assert d.kind == "approve" and "default.root_packages" in d.rule_key


def test_where_a_bot_s_tools_run_comes_from_its_config_and_fails_closed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from ruamel.yaml import YAML

    monkeypatch.setitem(sys.modules, "hermes_yaml", types.SimpleNamespace(safe_load=YAML(typ="safe").load))
    backends = load().own_computer_backends

    def own(text: str | None) -> bool:
        path = tmp_path / "config.yaml"
        if text is None:
            path.unlink(missing_ok=True)
        else:
            path.write_text(text)
        return on_own_computer(tmp_path, backends)

    assert own(None) is False  # no file: local
    assert own("terminal:\n  backend: local\n") is False
    assert own("model: x\n") is False
    assert own("terminal:\n  backend: weird\n") is False
    assert own("terminal: [\n") is False  # unreadable
    assert own("terminal:\n  backend: docker\n") is True
    assert own('terminal:\n  backend: docker\n  docker_volumes: ["/home/u/site:/project"]\n') is True
    assert own('terminal:\n  backend: docker\n  docker_volumes: ["/home/u:/data"]\n') is False
    assert own("terminal:\n  backend: docker\n  docker_mount_cwd_to_workspace: true\n") is False
    assert own("terminal:\n  backend: ssh\n  ssh_host: box.example\n") is True
    assert own("terminal:\n  backend: ssh\n  ssh_host: 127.0.0.1\n") is False
    assert own("terminal:\n  backend: ssh\n") is False


def test_an_edited_default_is_the_person_s_own_rule_and_still_asks_a_bot_on_its_own_computer() -> None:
    t = load()
    edited = [
        {"id": d.id, "type": "ask", "text": d.text, "source": "default", "kinds": list(d.kinds)}
        if d.id != "default.root_packages"
        else {
            "id": d.id,
            "type": "ask",
            "text": "Ask before sudo.",
            "source": "default",
            "edited": True,
            "kinds": list(d.kinds),
        }
        for d in t.defaults
    ]
    llm = FakeLlm(yes={"default.root_packages"})
    d = judge(
        "terminal", {"command": "sudo apt install x"}, rules=doc(*edited, defaults=False), llm=llm, own_computer=True
    )
    assert d.kind == "approve" and "default.root_packages" in d.rule_key
