"""A minimal W3C WebDriver client for WebKitWebDriver (no dependencies)."""
from __future__ import annotations

import base64
import json
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


class WD:
    def __init__(self, port: int):
        self.port = port
        self.sid: str | None = None

    def call(self, method: str, path: str, body: object | None = None, timeout: float = 60) -> object:
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}", method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read() or b"{}").get("value")
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path}: HTTP {e.code} {e.read().decode(errors='replace')[:400]}") from None

    def s(self, path: str) -> str:
        return f"/session/{self.sid}{path}"

    def new_session(self, binary: str, args: list[str], timeout: float = 120) -> None:
        caps = {"capabilities": {"alwaysMatch": {"webkitgtk:browserOptions": {"binary": binary, "args": args}}}}
        self.sid = self.call("POST", "/session", caps, timeout=timeout)["sessionId"]  # type: ignore[index]

    def js(self, script: str, *args: object, timeout: float = 30) -> object:
        return self.call("POST", self.s("/execute/sync"), {"script": script, "args": list(args)}, timeout=timeout)

    def js_async(self, script: str, *args: object, timeout: float = 60) -> object:
        return self.call("POST", self.s("/execute/async"), {"script": script, "args": list(args)}, timeout=timeout)

    def goto(self, url: str) -> None:
        self.call("POST", self.s("/url"), {"url": url})

    def shot(self, path: str | Path) -> None:
        png = self.call("GET", self.s("/screenshot"))
        Path(path).write_bytes(base64.b64decode(png))  # type: ignore[arg-type]

    def click_at(self, x: float, y: float) -> None:
        """a real pointer click at viewport coordinates (goes through WebKit's hit testing)"""
        self.call("POST", self.s("/actions"), {"actions": [{
            "type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"},
            "actions": [
                {"type": "pointerMove", "duration": 60, "origin": "viewport", "x": int(x), "y": int(y)},
                {"type": "pointerDown", "button": 0},
                {"type": "pause", "duration": 40},
                {"type": "pointerUp", "button": 0}]}]})
        self.call("DELETE", self.s("/actions"))

    def move_to(self, x: float, y: float) -> None:
        self.call("POST", self.s("/actions"), {"actions": [{
            "type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"},
            "actions": [{"type": "pointerMove", "duration": 60, "origin": "viewport", "x": int(x), "y": int(y)}]}]})

    def keys(self, text: str) -> None:
        acts = []
        for ch in text:
            acts += [{"type": "keyDown", "value": ch}, {"type": "keyUp", "value": ch}]
        self.call("POST", self.s("/actions"), {"actions": [{"type": "key", "id": "kb", "actions": acts}]})
        self.call("DELETE", self.s("/actions"))

    def quit(self) -> None:
        if self.sid:
            try:
                self.call("DELETE", self.s(""), timeout=20)
            except Exception:
                pass
            self.sid = None


def start_driver(port: int, env: dict[str, str], log: Path) -> tuple[subprocess.Popen, str]:
    """WebKitWebDriver under its own Xvfb; returns the process and the display"""
    runtime = env.get("XDG_RUNTIME_DIR") or tempfile.mkdtemp(prefix="hx-run-")
    disp = Path(runtime) / "display"
    p = subprocess.Popen(
        ["xvfb-run", "-a", "-s", "-screen 0 1440x900x24", "sh", "-c",
         f'echo "$DISPLAY $XAUTHORITY" > {disp}; exec WebKitWebDriver --port={port}'],
        env=env, stdout=log.open("ab"), stderr=subprocess.STDOUT, start_new_session=True)
    w = WD(port)
    end = time.time() + 60
    while time.time() < end:
        try:
            w.call("GET", "/status", timeout=3)
            break
        except Exception:
            time.sleep(0.3)
    return p, disp.read_text().strip() if disp.exists() else ""


def stop(p: subprocess.Popen | None) -> None:
    if p is None or p.poll() is not None or p.pid <= 1:
        return
    try:
        os.killpg(p.pid, 15)
        p.wait(10)
    except Exception:
        try:
            os.killpg(p.pid, 9)
        except Exception:
            pass
