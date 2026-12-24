from __future__ import annotations

import hashlib
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, replace
from functools import partial
from pathlib import Path
from typing import Any

from . import hx, policy
from ._vendor.contraprova.interfaces import TierLadder
from .blanks.service import BlankService
from .bots import engine_config
from .bots.origin import TurnOrigin, asked_by
from .bots.rules import BotRules, bot_name, rules_for
from .budget.month import MonthScanner
from .budget.run import RunBudget
from .config import (
    Loaded,
    Mode,
    ProjectConfig,
    Settings,
    default_settings,
    load_project,
    load_settings,
)
from .errors import InvalidParamsError, LedgerError, ModeLockedError, PricesError
from .forms.service import FormService
from .governance import host
from .governance.ladder import resolve_ladder
from .governance.links import WorkerLink
from .governance.roster import Roster
from .governance.runs import Cascades
from .hermes_api import PluginCtx, hermes_home, hermes_version
from .hx import HxClient
from .ledger import PriceBook, SessionLedger, build_book, ledger_filename, load_catalogue, project_costs, usage_records
from .ledger.store import LedgerEvent
from .policy import SessionPolicy
from .rules.data import load as rules_tables
from .rules.store import RulesDoc
from .turns import TurnTrack
from .util.log import get_logger
from .version import PLUGIN_VERSION

_log = get_logger("session")


@dataclass(slots=True)
class SessionState:
    session_id: str
    mode: Mode
    locked: bool = False
    cwd: str = ""
    model: str = ""
    provider: str = ""
    profile: str = ""
    ladder: Mapping[str, Any] | None = None
    start_tier: str | None = None
    gate_enabled: bool | None = None
    allowed: tuple[str, ...] | None = None
    settings: Settings = field(default_factory=default_settings)
    config_errors: tuple[str, ...] = ()
    project: ProjectConfig | None = None
    policy: SessionPolicy | None = None
    ledger: SessionLedger | None = None
    book: PriceBook | None = None
    spend_usd: float = 0.0
    unpriced: set[str] = field(default_factory=set)
    blocked_calls: dict[str, str] = field(default_factory=dict)
    blocked_rules: dict[str, tuple[str, str]] = field(default_factory=dict)
    lock: threading.RLock = field(default_factory=threading.RLock)
    track: TurnTrack = field(default_factory=TurnTrack)
    run: RunBudget = field(default_factory=RunBudget)
    origin: TurnOrigin | None = None
    careful: str = ""
    surface: str = "cli"
    careful_next: str | None = None
    running: bool = False
    continued: dict[str, Any] | None = None
    continue_block: str | None = None
    rewound: dict[str, Any] | None = None
    allowed_asks: dict[tuple[str, str, str], str] = field(default_factory=dict)

    @property
    def effective_mode(self) -> Mode:
        return "ungoverned" if self.track.active else self.mode

    def actor(self) -> str:
        if self.provider and self.model:
            return f"orchestrator:{self.provider}/{self.model}"
        return "plugin"


@dataclass(frozen=True, slots=True)
class Caller:
    state: SessionState
    link: WorkerLink | None = None

    @property
    def worker(self) -> bool:
        return self.link is not None


class Runtime:
    def __init__(
        self,
        ctx: PluginCtx,
        *,
        home: Path | None = None,
        provider_known: Callable[[str], bool] | None = None,
        delegation_backend: Callable[[], str | None] | None = None,
        active_parent: Callable[[], Any] | None = None,
        redactor: Callable[[str], str] | None = None,
        root: Path | None = None,
    ) -> None:
        self.ctx = ctx
        self._home = home
        self._root = root
        self.month_scanner = MonthScanner()
        self.pauses: dict[str, str] = {}
        self.board_folders: Callable[[str | None], str | None] | None = None
        self._defaults_given: set[str] = set()
        self._sessions: dict[str, SessionState] = {}
        self._registry_lock = threading.Lock()
        self.links: dict[str, WorkerLink] = {}
        self.cascades = Cascades()
        self.roster = Roster()
        self.forms: FormService | None = None
        self.blanks: BlankService | None = None
        self.provider_known = provider_known or host.provider_known
        self.delegation_backend = delegation_backend or host.delegation_backend
        self.active_parent = active_parent or host.active_parent
        self._redactor = redactor

    @property
    def home(self) -> Path:
        return self._home if self._home is not None else Path(hermes_home())

    @property
    def root(self) -> Path:
        return self._root if self._root is not None else Path(self._hermes_root())

    def bot_rules(self) -> BotRules | None:
        home, root = self.home, self.root
        name = bot_name(home, root)
        if name is None:
            return None
        if name not in self._defaults_given:
            from .bots.defaults import give

            give(root, name, home)
            self._defaults_given.add(name)
        return rules_for(home, root)

    def rules(self) -> RulesDoc:
        from .rules.store import read

        return read(self.root)

    def reviewer(self) -> Callable[..., Any] | None:
        llm = getattr(self.ctx, "llm", None)
        call = getattr(llm, "complete_structured", None) if llm is not None else None
        return call if callable(call) else None

    def redactor(self) -> Callable[[str], str]:
        engine = getattr(self.ctx, "redact_text", None)
        if callable(engine):
            return lambda text: str(engine(text, force=True))
        from .util.redact import redact_or_withhold

        return lambda text: redact_or_withhold(self.hx_client(), text)

    def parker(self) -> Callable[..., None]:
        from .rules.park import park

        root = self.root

        def parker(call: Any, session: Any, matched: Any, held: str) -> None:
            from . import activity
            from .rules.data import load
            from .rules.gate import summary

            pid = park(root, call, session, matched, held)
            activity.rule_refused(call.session_id or "", [r.id for r in matched], summary(call, load()), pid)

        return parker

    def approvals_problem(self) -> str:
        from .policy.protections import approvals_problem

        return approvals_problem(self.home)

    def boards(self) -> Callable[[str | None], str | None]:
        if self.board_folders is None:
            from .bots.boards import BoardFolders

            self.board_folders = BoardFolders.over(str(self.root))
        return self.board_folders

    def own_ledger_dirs(self, state: SessionState) -> tuple[Path, ...]:
        configured = state.settings.ledger_dir
        return (Path(configured),) if configured else ()

    def load_settings(self) -> Loaded:
        return load_settings(self.ctx.get_config)

    def price_book(self, settings: Settings) -> PriceBook:
        try:
            catalogue = load_catalogue(self.home, self.root)
        except PricesError:
            _log.error("the cached price catalogue is unusable; pricing from overrides only", exc_info=True)
            catalogue = None
        return build_book(settings, catalogue)

    def hx_client(self) -> HxClient | None:
        settings = self.load_settings().value
        return hx.get_client(settings.hx_path, self.home / "logs" / "boopis" / "hx.log")

    def recover_journals(self) -> None:
        from .ship.recover import journals_root, recover_all

        if not journals_root(self.home).is_dir():
            return
        client = self.hx_client()
        if client is None:
            _log.warning("journals exist but hx was not found; they stay until it is available")
            return

        def ledger_for(stem: str) -> SessionLedger:
            return SessionLedger(self.ledger_path(stem))

        recover_all(client, self.home, ledger_for)

    def ledger_path(self, session_id: str, settings: Settings | None = None) -> Path:
        configured = (settings or self.load_settings().value).ledger_dir
        base = Path(configured) if configured else self.home / "boopis" / "ledger"
        return base / ledger_filename(session_id)

    def state(self, session_id: str) -> SessionState:
        with self._registry_lock:
            found = self._sessions.get(session_id)
            if found is None:
                loaded = self.load_settings()
                found = SessionState(session_id, loaded.value.mode, settings=loaded.value, config_errors=loaded.errors)
                self._recover(found)
                self._sessions[session_id] = found
            return found

    def cwd_of(self, session_id: str) -> str:
        return self.state(session_id).cwd

    def live_states(self) -> list[SessionState]:
        with self._registry_lock:
            return list(self._sessions.values())

    def forget(self, session_id: str) -> SessionState | None:
        self.cascades.forget(session_id)
        self.roster.forget(session_id)
        with self._registry_lock:
            return self._sessions.pop(session_id, None)

    def caller(self, session_id: str) -> Caller:
        link = self.links.get(session_id)
        if link is not None:
            return Caller(self.lock(link.parent_session_id), link)
        return Caller(self.lock(session_id))

    def is_worker(self, session_id: str) -> bool:
        return session_id in self.links

    def policy_for(self, caller: Caller) -> SessionPolicy:
        base = caller.state.policy
        assert base is not None
        bot = self.bot_rules()
        base = replace(
            base,
            bot=bot,
            approvals_problem=self.approvals_problem() if bot is not None else "",
            rules=self.rules() if bot is not None else None,
            reviewer=self.reviewer() if bot is not None else None,
            redact=self.redactor() if bot is not None else None,
            park=self.parker() if bot is not None else None,
            asked_by=asked_by(caller.state.origin),
            origin=caller.state.origin,
            board_folder=self.boards() if bot is not None else None,
        )
        base = replace(
            base,
            careful=caller.state.careful,
            surface=caller.state.surface,
            mounts=engine_config.mounts_of(self.home) if bot is not None else (),
            own_computer=bot is not None
            and engine_config.on_own_computer(self.home, rules_tables().own_computer_backends),
            shell_elsewhere=partial(engine_config.shell_elsewhere, self.home),
        )
        if caller.link is None:
            return replace(base, mode="ungoverned") if caller.state.track.active else base
        return replace(base, role="worker", ship_closed=caller.link.closed_reason())

    def ladder_of(self, state: SessionState) -> TierLadder:
        return resolve_ladder(state.ladder if state.ladder is not None else state.settings.ladder)

    def start_tier_of(self, state: SessionState) -> str | None:
        return state.start_tier or state.settings.start_tier

    def _recover(self, state: SessionState) -> None:
        ledger = self._ledger_for(state)
        try:
            events = ledger.read()
        except Exception:  # noqa: BLE001 - recovery is best effort; a broken ledger shows on append
            _log.warning("ledger of session %s unreadable during recovery", state.session_id, exc_info=True)
            return
        opened = [e for e in events if e["type"] == "session.opened"]
        if opened:
            mode = opened[-1]["payload"].get("mode")
            if mode in ("governed", "ungoverned"):
                state.mode = mode
                state.locked = True
            payload = opened[-1]["payload"]
            if isinstance(payload.get("surface"), str):
                state.surface = payload["surface"]
            if isinstance(payload.get("careful"), str):
                state.careful = payload["careful"]
            for event in events:
                if event["type"] == "mode.changed" and event["payload"].get("scope") == "careful":
                    state.careful = str(event["payload"].get("to") or state.careful)

    def _ledger_for(self, state: SessionState) -> SessionLedger:
        if state.ledger is None:
            session_id = state.session_id

            def emit(event: LedgerEvent) -> None:
                if session_id:
                    self.ctx.emit_to_session(session_id, "ledger.appended", event)

            state.ledger = SessionLedger(self.ledger_path(session_id, state.settings), emit, self.redact)
        return state.ledger

    def redact(self, text: str) -> str:
        from .errors import BoopisError
        from .util.redact import redact_text

        if self._redactor is not None:
            return self._redactor(text)
        client = self.hx_client()
        if client is None:
            _log.warning("the hx binary was not found, so %d characters of ledger free text were withheld", len(text))
            return f"[withheld: redactor unavailable, {len(text)} chars]"
        try:
            return redact_text(client, text)
        except BoopisError as exc:
            raise LedgerError(f"free text could not be redacted for the ledger: {exc.message}") from exc

    def ledger(self, state: SessionState) -> SessionLedger:
        return self._ledger_for(state)

    def set_mode(
        self,
        session_id: str,
        mode: Mode,
        *,
        ladder: Mapping[str, Any] | None = None,
        gate_enabled: bool | None = None,
        start_tier: str | None = None,
        careful: str | None = None,
        surface: str | None = None,
    ) -> SessionState:
        state = self.state(session_id)
        with state.lock:
            if state.locked:
                raise ModeLockedError(
                    "the session's first prompt has been submitted; its mode is fixed for prompt caching",
                    data={"session_id": session_id, "mode": state.mode},
                )
            state.mode = mode
            if careful is not None:
                state.careful = careful
            if surface is not None:
                state.surface = surface
            if ladder is not None:
                state.ladder = ladder
            if gate_enabled is not None:
                state.gate_enabled = gate_enabled
            if start_tier is not None:
                names = self.ladder_of(state).names
                if start_tier not in names:
                    raise InvalidParamsError(
                        f"start_tier {start_tier!r} is not a tier of the ladder", data={"tiers": list(names)}
                    )
                state.start_tier = start_tier
        return state

    def lock(
        self, session_id: str, *, cwd: str = "", model: str = "", provider: str = "", profile: str = ""
    ) -> SessionState:
        state = self.state(session_id)
        with state.lock:
            if state.policy is not None:
                self._fill(state, model, provider)
                return state
            state.locked = True
            state.cwd = cwd or state.cwd or self._session_cwd()
            state.profile = profile or state.profile
            self._fill(state, model, provider)
            loaded = self.load_settings()
            state.settings, state.config_errors = loaded.value, loaded.errors
            project = load_project(state.cwd, self.home) if state.cwd else None
            state.project = project
            state.book = self.price_book(state.settings)
            state.policy = self._build_policy(state)
            self._bootstrap_spend(state)
            self._write_opened(state)
        return state

    @staticmethod
    def _fill(state: SessionState, model: str, provider: str) -> None:
        state.model = model or state.model
        state.provider = provider or state.provider

    def _session_cwd(self) -> str:
        try:
            return self.ctx.session_cwd()
        except Exception:  # noqa: BLE001 - outside a session context there is no cwd
            return ""

    def _hermes_root(self) -> str:
        try:
            from .bots.homes import default_root

            return str(default_root())
        except Exception:  # noqa: BLE001 - outside Hermes there is only this home
            return str(self.home)

    def take_trusted_project(self, state: SessionState) -> None:
        now = load_project(state.cwd, self.home)
        if now.trust != "trusted":
            return
        with state.lock:
            was = state.project
            state.project = now
            try:
                state.policy = self._build_policy(state)
            except Exception:
                state.project = was
                raise

    def _build_policy(self, state: SessionState) -> SessionPolicy:
        settings, project = state.settings, state.project
        rules = settings.permissions
        proj = project.settings if project is not None else None
        errors = list(state.config_errors)
        if project is not None and project.trust == "invalid":
            errors.extend(project.errors)
        for text in (
            *rules.allow,
            *rules.ask,
            *rules.deny,
            *(proj.permissions.allow if proj else ()),
            *(proj.permissions.ask if proj else ()),
            *(proj.permissions.deny if proj else ()),
        ):
            problem = policy.validate_rule(text)
            if problem:
                errors.append(problem)
        return SessionPolicy(
            mode=state.mode,
            cwd=state.cwd,
            deny=(*rules.deny, *(proj.permissions.deny if proj else ())),
            ask=(*rules.ask, *(proj.permissions.ask if proj else ())),
            allow=(*rules.allow, *(proj.permissions.allow if proj else ())),
            default=rules.default,
            protected=proj.protected if proj else (),
            config_error="; ".join(errors),
            exec_network=settings.exec.network,
            hermes_home=str(self.home),
            hermes_root=str(self.root),
        )

    def _bootstrap_spend(self, state: SessionState) -> None:
        try:
            records = usage_records(self._ledger_for(state).read())
        except Exception:  # noqa: BLE001
            return
        if records:
            costs = project_costs(records, self.price_book(state.settings), state.settings.subscription_providers)
            state.spend_usd = costs.billed_usd or 0.0
            state.unpriced.update(costs.billed_unpriced)

    def _write_opened(self, state: SessionState) -> None:
        gate = state.project.settings.gate_command if state.project else None
        payload: dict[str, Any] = {
            "session_id": state.session_id,
            "mode": state.mode,
            "cwd": state.cwd,
            "hermes_version": hermes_version(),
            "plugin_version": PLUGIN_VERSION,
            "profile": state.profile,
            "price_table": self.price_book(state.settings).version,
        }
        if state.mode == "governed":
            payload["ladder"] = self.ladder_of(state).to_dict()
        if gate:
            payload["gate_command_sha256"] = hashlib.sha256(gate.encode("utf-8")).hexdigest()
        if state.project is not None and state.project.trust != "absent":
            payload["project_trust"] = state.project.trust
        if state.careful:
            payload["careful"] = state.careful
        if state.surface != "cli":
            payload["surface"] = state.surface
        if state.continued is not None:
            payload["parent_session_id"] = state.continued["parent_session_id"]
            payload["continued"] = {k: v for k, v in state.continued.items() if k != "parent_session_id"}
        self._ledger_for(state).append("session.opened", "plugin", payload)
