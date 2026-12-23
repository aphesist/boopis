from __future__ import annotations

import importlib.util
import os
import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import pytest
from hypothesis import settings

_fresh = os.environ.get("BOOPIS_FRESH_EXAMPLES")
settings.register_profile("same every time", derandomize=True)
settings.register_profile("fresh", derandomize=False, max_examples=int(_fresh) if _fresh else 100)
settings.load_profile("fresh" if _fresh else "same every time")

sys.path.insert(0, str(Path(__file__).parent))

_src = os.environ.get("HX_HERMES_SRC")
if _src and _src not in sys.path:
    sys.path.append(_src)

if _src and importlib.util.find_spec("hermes_yaml") is None:
    raise RuntimeError("HX_HERMES_SRC does not hold the engine's modules, so the tests that need them would only skip")

from boopis import hooks  # noqa: E402
from boopis.hermes_api import bind  # noqa: E402
from boopis.session import Runtime  # noqa: E402
from signin_kit import clean_channel_state, host_secrets  # noqa: E402, F401 - fixtures the sign-in tests use
from support import FakeCtx  # noqa: E402


@pytest.fixture
def home(tmp_path: Path) -> Path:
    path = tmp_path / "hermes-home"
    path.mkdir()
    return path


@pytest.fixture
def project(tmp_path: Path) -> Path:
    path = tmp_path / "project"
    (path / ".hermes").mkdir(parents=True)
    return path


@pytest.fixture
def make_runtime(home: Path, project: Path, monkeypatch: pytest.MonkeyPatch) -> Callable[..., tuple[Runtime, FakeCtx]]:
    monkeypatch.setenv("HERMES_HOME", str(home))

    def build(config: Mapping[str, Any] | None = None) -> tuple[Runtime, FakeCtx]:
        ctx = FakeCtx(config, cwd=str(project))
        bind(ctx)
        runtime = Runtime(ctx, home=home)
        hooks.install(runtime)
        return runtime, ctx

    return build
