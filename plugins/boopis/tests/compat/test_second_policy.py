from __future__ import annotations

import json
import os
import sys
import types
from pathlib import Path
from typing import Any

import pytest
from boopis.compat.scan import ScanEnv
from boopis.compat.snapshot import build
from boopis.policy import ToolCall, check


@pytest.fixture
def place(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    home, project = tmp_path / "home", tmp_path / "project"
    home.mkdir()
    (project / ".claude").mkdir(parents=True)
    (project / ".claude" / "settings.json").write_text(json.dumps({"permissions": {"deny": ["Bash(rm *)"]}}))
    (project / "src").mkdir()
    fake = types.ModuleType("hermes_yaml")
    fake.safe_load = json.loads  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "hermes_yaml", fake)
    return home, project


@pytest.mark.parametrize(("backend", "here"), [("local", True), ("docker", False)])
def test_a_project_s_own_rules_are_judged_with_where_the_shell_runs(
    place: tuple[Path, Path], monkeypatch: pytest.MonkeyPatch, backend: str, here: bool
) -> None:
    home, project = place
    snap = build("s1", str(project), home, ScanEnv(cwd=project, home=home))
    assert snap.policy is not None
    (home / "config.yaml").write_text(json.dumps({"terminal": {"backend": backend}}))
    listed: list[str] = []
    real = os.scandir

    def scandir(path: Any) -> Any:
        listed.append(str(path))
        return real(path)

    monkeypatch.setattr(os, "scandir", scandir)
    assert (
        check(ToolCall("terminal", {"command": "ls s*/a.py && cd s* && ls"}, "s1", "c1"), snap.policy).kind == "allow"
    )
    assert bool(listed) is here
    assert check(ToolCall("terminal", {"command": "rm x"}, "s1", "c1"), snap.policy).kind == "block"


def test_a_project_s_own_rule_on_a_name_matches_it_at_any_path(place: tuple[Path, Path]) -> None:
    home, project = place
    snap = build("s1", str(project), home, ScanEnv(cwd=project, home=home))
    assert snap.policy is not None
    for command in ("rm x", "/bin/rm x", "./tools/rm x", "if true; then /bin/rm x; fi"):
        assert check(ToolCall("terminal", {"command": command}, "s1", "c1"), snap.policy).kind == "block", command
    assert check(ToolCall("terminal", {"command": "ls /bin/rm"}, "s1", "c1"), snap.policy).kind == "allow"
