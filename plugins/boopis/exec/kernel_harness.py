from __future__ import annotations

import asyncio
import contextlib
import contextvars
import os
import shlex
import signal
import sys
import time
from collections.abc import Awaitable, Callable, Iterable, Mapping, Sequence
from typing import Any

__all__ = [
    "CallLimitExceeded",
    "ToolDenied",
    "ToolError",
    "ask",
    "diagnostics",
    "leave_blank",
    "mcp",
    "parallel",
    "request_credential",
    "request_input",
    "sh",
    "tool",
]

Request = Callable[[str, dict[str, Any]], Awaitable[Any]]
CELL_ID: contextvars.ContextVar[str] = contextvars.ContextVar("hx_cell_id", default="")

scratch = os.environ.get("HX_SCRATCH", "")
workspace = os.getcwd()
_request: Request | None = None
_limits: dict[str, Any] = {"concurrency": 8, "sh_output_cap": 1 << 20}


class ToolError(Exception):
    def __init__(self, message: str, code: str = "hx.internal_error", data: Mapping[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.data = dict(data or {})


class ToolDenied(ToolError): ...


class CallLimitExceeded(ToolError): ...


class RpcError(Exception):
    def __init__(self, code: str, message: str, data: Mapping[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.data = dict(data or {})


def install(request: Request, *, concurrency: int, sh_output_cap: int) -> None:
    global _request
    _request = request
    _limits["concurrency"] = concurrency
    _limits["sh_output_cap"] = sh_output_cap


def _as_error(exc: RpcError) -> ToolError:
    cls = {"hx.policy.denied": ToolDenied, "hx.exec.call_limit": CallLimitExceeded}.get(exc.code, ToolError)
    return cls(str(exc), exc.code, exc.data)


async def _call(method: str, params: dict[str, Any]) -> Any:
    if _request is None:
        raise ToolError("the harness is not connected to the plugin", "hx.kernel.dead")
    try:
        return await _request(method, {**params, "cell_id": CELL_ID.get()})
    except RpcError as exc:
        raise _as_error(exc) from None


async def tool(name: str, /, **args: Any) -> Any:
    reply = await _call("tool.call", {"name": name, "args": args})
    _feedback(reply)
    return reply["result"]


async def mcp(server: str, name: str, /, **args: Any) -> Any:
    reply = await _call("mcp.call", {"server": server, "tool": name, "args": args})
    _feedback(reply)
    return reply["result"]


def _feedback(reply: Mapping[str, Any]) -> None:
    if reply.get("hook_feedback"):
        print("[Claude Code hook feedback]", reply["hook_feedback"], file=sys.stderr)


def _coroutine(item: Any) -> Awaitable[Any]:
    if isinstance(item, Mapping):
        return tool(str(item["tool"]), **dict(item.get("args") or {}))
    if isinstance(item, Sequence) and not isinstance(item, (str, bytes)) and len(item) in (1, 2):
        return tool(str(item[0]), **dict(item[1] if len(item) == 2 else {}))
    if hasattr(item, "__await__"):
        return item  # type: ignore[no-any-return]
    raise TypeError(f"parallel() takes (name, args) pairs, {{'tool', 'args'}} dicts or awaitables, got {item!r}")


async def parallel(calls: Iterable[Any], limit: int | None = None) -> list[Any]:
    gate = asyncio.Semaphore(max(int(limit or _limits["concurrency"]), 1))

    async def one(item: Any) -> Any:
        coro = _coroutine(item)
        async with gate:
            return await coro

    return list(await asyncio.gather(*(one(c) for c in calls), return_exceptions=True))


async def leave_blank(question: str, options: Sequence[str] = (), blocks: Sequence[str] = ()) -> dict[str, Any]:
    reply: dict[str, Any] = await _call(
        "blank.open", {"question": question, "options": list(options), "blocks": list(blocks)}
    )
    return reply


def _wait_args(wait: bool, timeout_s: float | None) -> dict[str, Any]:
    return {"wait": wait, **({"timeout_s": timeout_s} if timeout_s is not None else {})}


async def request_input(
    kind: str,
    title: str,
    schema: Mapping[str, Any],
    *,
    body: str = "",
    wait: bool = False,
    timeout_s: float | None = None,
    submit: Mapping[str, Any] | None = None,
    cancel: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "kind": kind,
        "title": title,
        "body": body,
        "schema": dict(schema),
        **_wait_args(wait, timeout_s),
    }
    if submit is not None:
        params["submit"] = dict(submit)
    if cancel is not None:
        params["cancel"] = dict(cancel)
    reply: dict[str, Any] = await _call("form.open", params)
    return reply


async def request_credential(
    host: str = "",
    provider: str = "",
    *,
    title: str = "",
    reason: str = "",
    wait: bool = False,
    timeout_s: float | None = None,
) -> dict[str, Any]:
    reply: dict[str, Any] = await _call(
        "form.open",
        {
            "preset": "credential",
            "host": host,
            "provider": provider,
            "title": title,
            "reason": reason,
            **_wait_args(wait, timeout_s),
        },
    )
    return reply


async def ask(
    question: str,
    options: Sequence[str] = (),
    *,
    multi: bool = False,
    other: bool = False,
    reason: str = "",
    wait: bool = False,
    timeout_s: float | None = None,
) -> dict[str, Any]:
    reply: dict[str, Any] = await _call(
        "form.open",
        {
            "preset": "ask",
            "question": question,
            "options": list(options),
            "multi": multi,
            "other": other,
            "reason": reason,
            **_wait_args(wait, timeout_s),
        },
    )
    return reply


async def diagnostics(paths: Sequence[str]) -> dict[str, Any]:
    reply: dict[str, Any] = await _call("diagnostics", {"paths": list(paths)})
    return reply


def _descendants(root: int) -> list[int]:
    parent: dict[int, int] = {}
    try:
        names = os.listdir("/proc")
    except OSError:
        return []
    for name in names:
        if not name.isdigit():
            continue
        try:
            with open(f"/proc/{name}/stat", "rb") as fh:
                stat = fh.read().decode("utf-8", "replace")
            parent[int(name)] = int(stat.rsplit(")", 1)[1].split()[1])
        except (OSError, ValueError, IndexError):
            continue
    found: list[int] = []
    frontier = [root]
    while frontier:
        pid = frontier.pop()
        for child, ppid in parent.items():
            if ppid == pid and child not in found:
                found.append(child)
                frontier.append(child)
    return found


def kill_tree(pid: int) -> None:
    doomed = [pid, *_descendants(pid)]
    with contextlib.suppress(OSError):
        os.killpg(pid, signal.SIGKILL)
    for victim in doomed:
        with contextlib.suppress(OSError):
            os.kill(victim, signal.SIGKILL)


class _Capped:
    def __init__(self, cap: int) -> None:
        self.cap = cap
        self.kept = bytearray()
        self.total = 0

    def add(self, chunk: bytes) -> None:
        self.total += len(chunk)
        if len(self.kept) < self.cap:
            self.kept += chunk[: self.cap - len(self.kept)]

    def text(self) -> str:
        return bytes(self.kept).decode("utf-8", "replace")


async def _reap_group(pgid: int) -> None:
    # HAZARD: the kernel is init of its PID namespace: an orphan is a zombie on the process limit until it waits.
    deadline = time.monotonic() + 1.0
    while time.monotonic() < deadline:
        try:
            pid, _ = os.waitpid(-pgid, os.WNOHANG)
        except ChildProcessError:
            return
        if pid == 0:
            await asyncio.sleep(0.01)


async def _drain(stream: asyncio.StreamReader, into: _Capped) -> None:
    while chunk := await stream.read(65536):
        into.add(chunk)


async def sh(
    argv: Sequence[Any], timeout: float | None = 60, *, cwd: str | None = None, input: str | None = None
) -> dict[str, Any]:
    if isinstance(argv, str) or not argv or not all(isinstance(a, str) for a in argv):
        raise ToolError("sh takes an argv list of strings, e.g. ['git', 'status']; use ['sh', '-c', text] for a shell")
    reply = await _call("sh.call", {"argv": list(argv), "command": shlex.join(argv)})
    started = time.monotonic()
    done: dict[str, Any] = {"call_id": reply["call_id"], "status": "error"}
    try:
        result = await _run(list(argv), timeout, cwd, input)
        done.update(status="ok", exit=result["exit"], timed_out=result["timed_out"])
        return result
    except asyncio.CancelledError:
        done["status"] = "cancelled"
        raise
    finally:
        done["duration_ms"] = int((time.monotonic() - started) * 1000)
        with contextlib.suppress(Exception):
            await _call("sh.done", done)


async def _run(argv: list[str], timeout: float | None, cwd: str | None, text: str | None) -> dict[str, Any]:
    cap = int(_limits["sh_output_cap"])
    started = time.monotonic()
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.PIPE if text is not None else asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=cwd or None,
            start_new_session=True,
        )
    except OSError as exc:
        raise ToolError(f"cannot run {argv[0]!r}: {exc}", "hx.exec.sh_failed") from None
    assert proc.stdout is not None
    assert proc.stderr is not None
    out, err = _Capped(cap), _Capped(cap)
    readers = [asyncio.ensure_future(_drain(s, b)) for s, b in ((proc.stdout, out), (proc.stderr, err))]
    timed_out = False
    try:
        if text is not None and proc.stdin is not None:
            try:
                proc.stdin.write(text.encode())
                await proc.stdin.drain()
                proc.stdin.close()
            except (BrokenPipeError, ConnectionResetError):
                pass
        await asyncio.wait_for(proc.wait(), timeout)
        await asyncio.wait(readers, timeout=0.5)
    except TimeoutError:
        timed_out = True
    finally:
        straggler = proc.returncode is None or not all(r.done() for r in readers)
        if straggler:
            kill_tree(proc.pid)
        await proc.wait()
        if straggler:
            await _reap_group(proc.pid)
        await asyncio.wait(readers, timeout=1)
        for reader in readers:
            reader.cancel()
    return {
        "exit": proc.returncode,
        "stdout": out.text(),
        "stderr": err.text(),
        "truncated": out.total > len(out.kept) or err.total > len(err.kept),
        "timed_out": timed_out,
        "duration_ms": int((time.monotonic() - started) * 1000),
    }
