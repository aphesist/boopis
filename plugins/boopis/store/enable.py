from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Protocol

from ..util.proc import run_captured, safe_env
from .data import limit

PASS_THROUGH = (
    "HERMES_",
    "UV_",
    "SSL_CERT_",
    "REQUESTS_CA_BUNDLE",
    "CURL_CA_BUNDLE",
    "NODE_EXTRA_CA_CERTS",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
)


class Enabler(Protocol):
    def enable(self, slug: str) -> tuple[bool, str]: ...

    def disable(self, slug: str) -> tuple[bool, str]: ...


class EngineCli:
    def __init__(self, home: Path) -> None:
        self.home = home

    def _run(self, verb: str, slug: str) -> tuple[bool, str]:
        passed = {k: v for k, v in os.environ.items() if k.startswith(PASS_THROUGH)}
        env = safe_env({**passed, "HERMES_HOME": str(self.home)})
        result = run_captured(
            [sys.executable, "-m", "hermes_cli.main", "plugins", verb, slug],
            timeout_s=float(limit("enable_timeout_s")),
            env=env,
        )
        if result.returncode == 0:
            return True, ""
        tail = (result.stderr or result.stdout).strip().splitlines()[-1:] or ["no output"]
        return False, f"the engine's `plugins {verb}` failed: {tail[0][:200]}"

    def enable(self, slug: str) -> tuple[bool, str]:
        return self._run("enable", slug)

    def disable(self, slug: str) -> tuple[bool, str]:
        return self._run("disable", slug)
