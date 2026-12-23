"""Bring up the packaged app for a first run: the engine stack with the fake model (serve_stack.py, --app-gateway), WebKitWebDriver
under Xvfb, and the app with a FRESH home (no setup.json, no UI profile), so the real first run plays.

Used by walk.py (import) and, for exploring, on its own:
    python3 -I harness.py <app binary or AppRun> <state.json>     # runs until stdin closes / SIGTERM; writes the session to state.json
"""
from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wd import WD, start_driver, stop  # noqa: E402

REPO = Path(os.environ.get("HX_REPO", "/home/user/hx-wt/w33-repass"))
E2E_LOCAL = Path(os.environ.get("HX_E2E_LOCAL", "/tmp/claude-0/s/195936416478/scratchpad/e2e-local"))


def free_port() -> int:
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def without_runtimes(path: str, into: Path) -> str:
    into.mkdir(parents=True, exist_ok=True)
    for d in path.split(os.pathsep):
        try:
            for e in os.scandir(d):
                if e.name not in ("docker", "podman") and not (into / e.name).exists():
                    (into / e.name).symlink_to(e.path)
        except OSError:
            pass
    return str(into)


class App:
    def __init__(self, app: str, log_dir: Path):
        self.app = str(Path(app).resolve())
        self.log_dir = log_dir
        log_dir.mkdir(parents=True, exist_ok=True)
        self.stack: subprocess.Popen | None = None
        self.driver: subprocess.Popen | None = None
        self.wd: WD | None = None
        self.info: dict = {}

    def start(self) -> WD:
        rt = E2E_LOCAL / "runtime"
        senv = {**os.environ, "HX_E2E_RUNTIME": str(rt), "HX_E2E_RUNTIME_ROOT": str(rt),
                "PYTHONPATH": f"{rt}/hermes-agent:{E2E_LOCAL}/contraprova-src/src", "PYTHONDONTWRITEBYTECODE": "1"}
        cmd = ["uv", "run", "--no-project", "--python", "3.11", "--with", "ruamel.yaml", "python",
               str(REPO / "tests/e2e/serve_stack.py"), "--governed-default", "--app-gateway"]
        self.stack = subprocess.Popen(cmd, env=senv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=(self.log_dir / "stack.log").open("ab"), text=True, start_new_session=True)
        line = self.stack.stdout.readline()  # type: ignore[union-attr]
        if not line:
            raise SystemExit("the engine stack did not start (see stack.log)")
        self.info = json.loads(line)
        runtime = tempfile.mkdtemp(prefix="hx-run-"); os.chmod(runtime, 0o700)
        env = {**os.environ, **self.info["env"], "BOOPIS_HERMES": "existing", "XDG_RUNTIME_DIR": runtime,
               "GDK_BACKEND": "x11", "APPIMAGE_EXTRACT_AND_RUN": "1", "TAURI_WEBVIEW_AUTOMATION": "true",
               "WEBKIT_DISABLE_COMPOSITING_MODE": "1", "LIBGL_ALWAYS_SOFTWARE": "1", "RUST_LOG": "info",
               "NO_AT_BRIDGE": "1",
               "PATH": without_runtimes(self.info["env"].get("PATH", os.environ.get("PATH", "")), Path(runtime) / "bin")}
        self.env = env
        port = free_port()
        self.driver, self.display = start_driver(port, env, self.log_dir / "driver.log")
        self.wd = WD(port)
        self.wd.new_session(self.app, [], timeout=180)
        return self.wd

    def relaunch(self) -> WD:
        """quit the app (its WebDriver session) and start it again on the same home and profile, as a person relaunching it"""
        assert self.wd is not None
        self.wd.quit()
        time.sleep(3)
        self.wd.new_session(self.app, [], timeout=180)
        return self.wd

    def close(self) -> None:
        if self.wd:
            self.wd.quit()
        stop(self.driver)
        if self.stack and self.stack.poll() is None:
            try:
                self.stack.stdin.close()  # type: ignore[union-attr]
                self.stack.wait(60)
            except Exception:
                stop(self.stack)


if __name__ == "__main__":
    a = App(sys.argv[1], HERE / "logs")
    state = Path(sys.argv[2])
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    try:
        w = a.start()
        state.write_text(json.dumps({"port": w.port, "sid": w.sid, "home": a.info["home"], "workdir": a.info["workdir"], "display": a.display}))
        print("ready", state.read_text(), flush=True)
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        a.close()
