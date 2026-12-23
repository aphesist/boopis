from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal

Mode = Literal["governed", "ungoverned"]
Fallback = Literal["allow", "ask", "deny"]
TrustStatus = Literal["trusted", "untrusted", "absent", "invalid"]


@dataclass(frozen=True, slots=True)
class PermissionRules:
    allow: tuple[str, ...] = ()
    ask: tuple[str, ...] = ()
    deny: tuple[str, ...] = ()
    default: Fallback = "allow"


@dataclass(frozen=True, slots=True)
class PricesSettings:
    refresh_enabled: bool = True
    overrides: Mapping[str, Mapping[str, float]] = field(default_factory=dict)
    aliases: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class PackSettings:
    max_bytes: int = 131072


@dataclass(frozen=True, slots=True)
class ExecSettings:
    timeout_ms: int = 120000
    max_timeout_ms: int = 300000
    kill_grace_ms: int = 5000
    start_timeout_ms: int = 15000
    max_calls_per_cell: int = 50
    max_concurrency: int = 8
    output_cap_bytes: int = 30000
    result_cap_bytes: int = 10000
    spill_cap_bytes: int = 16777216
    call_result_cap_bytes: int = 1048576
    sh_output_cap_bytes: int = 1048576
    max_kernels: int = 4
    idle_timeout_s: int = 900
    max_lifetime_s: int = 3600
    memory_mb: int = 2048
    max_processes: int = 256
    network: Literal["off", "loopback", "on"] = "off"


@dataclass(frozen=True, slots=True)
class GateSettings:
    allow_unsandboxed: bool = False


@dataclass(frozen=True, slots=True)
class FormSettings:
    max_open: int = 20
    expires_s: int = 3600
    wait_default_s: int = 120
    wait_max_s: int = 300


@dataclass(frozen=True, slots=True)
class CascadeSettings:
    output_tail_chars: int = 3000
    diff_chars: int = 6000
    brief_max_chars: int = 8000


@dataclass(frozen=True, slots=True)
class Settings:
    mode: Mode = "governed"
    ladder: Mapping[str, Any] | None = None
    start_tier: str | None = None
    forks: bool = False
    cascade: CascadeSettings = CascadeSettings()
    cost_cap_usd: float | None = None
    prices: PricesSettings = PricesSettings()
    pack: PackSettings = PackSettings()
    exec: ExecSettings = ExecSettings()
    forms: FormSettings = FormSettings()
    gate: GateSettings = GateSettings()
    subscription_providers: tuple[str, ...] = ()
    permissions: PermissionRules = PermissionRules()
    hx_path: str = ""
    ledger_dir: str = ""


@dataclass(frozen=True, slots=True)
class ProjectSettings:
    gate_command: str | None = None
    gate_timeout_s: int = 600
    gate_git: bool = False
    protected: tuple[str, ...] = ()
    permissions: PermissionRules = PermissionRules()
    data_policy: Mapping[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class ProjectConfig:
    settings: ProjectSettings
    trust: TrustStatus
    path: str = ""
    content_hash: str = ""
    errors: tuple[str, ...] = ()
    ignored: tuple[str, ...] = ()

    def report(self) -> dict[str, Any]:
        return {
            "trust": self.trust,
            "path": self.path,
            "content_hash": self.content_hash,
            "errors": list(self.errors),
            "ignored": list(self.ignored),
        }
