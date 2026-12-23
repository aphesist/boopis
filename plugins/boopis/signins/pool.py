from __future__ import annotations

import contextlib
import contextvars
import threading
import uuid
from collections.abc import Callable, Generator
from dataclasses import dataclass, field
from typing import Any, Literal

from ..util.log import get_logger

Outcome = Literal["added", "replaced", "kept", "removed", "none", "no_host"]
HELD: tuple[Outcome, ...] = ("added", "replaced", "kept")
BACKOFF_MAX_S = 30 * 60.0


@dataclass(frozen=True, slots=True)
class Grant:
    token: str = field(repr=False)
    base_url: str | None = None


@dataclass(frozen=True, slots=True)
class Row:
    provider: str
    source: str
    label: str
    default_base_url: str | None
    read: Callable[[], Grant | None]


def read_ref(ref: str) -> str | None:
    from ..hostsecrets.channel import ChannelError, HostChannel

    try:
        return HostChannel().get(ref)
    except ChannelError as exc:
        if exc.kind == "not_found":
            return None
        raise


def pool_api() -> Any:
    from agent import credential_pool  # pyright: ignore[reportMissingImports]  # the engine's public plugin API

    return credential_pool


@contextlib.contextmanager
def root_scope() -> Generator[None]:
    from ..hermes_api import home_secret_scope

    with home_secret_scope():
        yield


def holds_ours(api: Any, row: Row) -> bool:
    stored = api.read_credential_pool(row.provider) or ()
    return any(isinstance(p, dict) and p.get("source") == row.source for p in stored)


def sync(row: Row, api_factory: Callable[[], Any], lock: threading.Lock, log_name: str) -> Outcome:
    from ..hostsecrets.channel import ChannelError

    log = get_logger(f"signins.{log_name}")
    with lock:
        try:
            grant = row.read()
        except ChannelError as exc:
            log.debug("no %s sign-in from the host (%s)", log_name, exc.kind)
            return "no_host"
        api = api_factory()
        if grant is None and not holds_ours(api, row):
            return "none"
        with root_scope():
            return _match(row, api, grant, log, log_name)


def _match(row: Row, api: Any, grant: Grant | None, log: Any, log_name: str) -> Outcome:
    pool = api.load_pool(row.provider)
    ours = [(i, e) for i, e in enumerate(pool.entries(), start=1) if getattr(e, "source", "") == row.source]
    base_url = (grant.base_url or row.default_base_url) if grant is not None else None
    if (
        grant is not None
        and len(ours) == 1
        and ours[0][1].access_token == grant.token
        and (getattr(ours[0][1], "base_url", None) or None) == (base_url or None)
    ):
        return "kept"
    for index, _ in reversed(ours):
        pool.remove_index(index)
    if grant is None:
        if ours:
            log.info("the %s sign-in was removed from the runtime (signed out)", log_name)
            return "removed"
        return "none"
    entry = api.PooledCredential(
        provider=row.provider,
        id=uuid.uuid4().hex[:6],
        label=row.label,
        auth_type=api.AUTH_TYPE_API_KEY,
        priority=0,
        source=row.source,
        access_token=grant.token,
        base_url=base_url,
    )
    added = pool.add_entry(entry)
    pool.move_entry(added.id, 0)
    log.info("the %s sign-in was %s in the runtime", log_name, "renewed" if ours else "added")
    return "replaced" if ours else "added"


def next_wait(outcome: Outcome | None, every_s: float, waiting_s: float) -> float:
    return every_s if outcome in HELD else waiting_s


@dataclass(slots=True)
class Watch:
    name: str
    logger: str
    failures: int = 0

    def look(self, sync: Callable[[], Outcome]) -> Outcome | None:
        log = get_logger(self.logger)
        try:
            outcome = sync()
        except Exception:
            self.failures += 1
            if self.failures == 1:
                log.warning(
                    "could not hand the %s sign-in to the runtime; trying again later", self.name, exc_info=True
                )
            else:
                log.debug("the %s sign-in still cannot reach the runtime (%d tries)", self.name, self.failures)
            return None
        if self.failures:
            log.info("the %s sign-in reaches the runtime again after %d failed tries", self.name, self.failures)
            self.failures = 0
        return outcome

    def wait(self, outcome: Outcome | None, every_s: float, waiting_s: float) -> float:
        if outcome is None and self.failures:
            return min(waiting_s * 2 ** min(self.failures - 1, 16), BACKOFF_MAX_S)
        return next_wait(outcome, every_s, waiting_s)


def start(
    watch: Watch, sync: Callable[[], Outcome], thread_name: str, every_s: float, waiting_s: float
) -> threading.Event:
    stop = threading.Event()
    context = contextvars.copy_context()

    def loop() -> None:
        while True:
            if stop.wait(watch.wait(watch.look(sync), every_s, waiting_s)):
                return

    threading.Thread(target=context.run, args=(loop,), daemon=True, name=thread_name).start()
    return stop
