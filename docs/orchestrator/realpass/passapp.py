"""The packaged app as a person gets it: its own bundled engine (no BOOPIS_HERMES), a fresh HOME and XDG dirs, a stand-in `claude`
on PATH (realapp/fakeclaude/claude) that answers through the fake model server, WebKitWebDriver under Xvfb, and a recording."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from harness import free_port  # noqa: E402
from pids import Tracker  # noqa: E402
from wd import WD, start_driver, stop  # noqa: E402

REPO = Path(os.environ.get("HX_REPO", "/home/user/boopis"))


class PassApp:
    def __init__(self, app: str, out: Path, docker: float | None = None, root: str | None = None):
        self.docker = docker
        self.app = str(Path(app).resolve())
        self.out = out
        out.mkdir(parents=True, exist_ok=True)
        self.root = Path(root) if root else Path(tempfile.mkdtemp(prefix="", dir=str(HERE.parent / "h")))
        self.data = self.root / "d"  # short, so the engine's socket path stays under 108 bytes
        self.data.mkdir(exist_ok=True)
        self.track = Tracker(self.root)
        self.procs = subprocess.Popen([sys.executable, '-B', str(HERE / 'procs.py'), str(self.root), str(out / 'procs.jsonl')])
        self.track.add(self.procs.pid)
        self.home = self.root / "home"
        self.driver = None
        self.fake = None
        self.rec = None
        self.wd: WD | None = None
        self.display = ""

    def start(self, record: bool = True) -> WD:
        h = self.home
        for d in ("", ".config", ".local/share", ".cache", ".local/state", ".local/bin", "Documents"):
            (h / d).mkdir(parents=True, exist_ok=True)
        small = os.environ.get("PASS_SMALL_DATA_MB")
        if small:  # the app's data folder on a small tmpfs (RAM-bounded, this run only): a disk too full for the runtime
            subprocess.run(["mount", "-t", "tmpfs", "-o", f"size={int(small)}m", "tmpfs", str(h / ".local/share")], check=True)
            self.small_mount = h / ".local/share"
        # the fake model, its own process (the stand-in claude asks it for each turn)
        self.fake_port = free_port()
        self.fake = subprocess.Popen([sys.executable, "-I", "-B", str(HERE / "fakeclaude" / "serve_fake.py"), str(self.fake_port), str(REPO / "tests/e2e")],
                                     stdout=(self.out / "fake-model.log").open("ab"), stderr=subprocess.STDOUT, start_new_session=True)
        shutil.copy(HERE / "fakeclaude" / "claude", h / ".local/bin/claude")
        os.chmod(h / ".local/bin/claude", 0o755)
        (h / ".local/bin/claude-fake.json").write_text(json.dumps({"url": f"http://127.0.0.1:{self.fake_port}", "log": str(self.out / "fake-claude.jsonl")}))
        if self.docker is not None:  # a container runtime that answers, whose image takes `docker` s to download
            shutil.copy(HERE / "fakeclaude" / "docker", h / ".local/bin/docker"); os.chmod(h / ".local/bin/docker", 0o755)
            (h / ".local/bin/docker-fake.json").write_text(json.dumps({"pull_seconds": self.docker, "log": str(self.out / "fake-docker.jsonl"), "mark": str(self.root / "image-pulled")}))
        runtime = self.root / "run"
        runtime.mkdir(mode=0o700, exist_ok=True)
        base_path = os.environ.get("PATH", "/usr/bin:/bin")
        # a computer with no container runtime unless the host has one (docker/podman are left out, as on the CI smoke)
        bin_ = self.root / "bin"
        bin_.mkdir(exist_ok=True)
        for d in base_path.split(os.pathsep):
            try:
                for e in os.scandir(d):
                    if e.name not in ("docker", "podman", "claude", "hermes") and not (bin_ / e.name).exists():
                        (bin_ / e.name).symlink_to(e.path)
            except OSError:
                pass
        env = {k: v for k, v in os.environ.items() if not k.startswith(("HERMES_", "HX_", "BOOPIS_", "ANTHROPIC", "OPENAI", "CLAUDE"))}
        env.update({"HOME": str(h), "XDG_CONFIG_HOME": str(h / ".config"), "XDG_DATA_HOME": str(self.data),
                    "XDG_CACHE_HOME": str(h / ".cache"), "XDG_STATE_HOME": str(h / ".local/state"), "XDG_RUNTIME_DIR": str(runtime),
                    "PATH": f"{h / '.local/bin'}{os.pathsep}{bin_}", "GDK_BACKEND": "x11", "APPIMAGE_EXTRACT_AND_RUN": "1",
                    "TAURI_WEBVIEW_AUTOMATION": "true", "WEBKIT_DISABLE_COMPOSITING_MODE": "1", "LIBGL_ALWAYS_SOFTWARE": "1",
                    "RUST_LOG": os.environ.get("PASS_RUST_LOG", "info"), "NO_AT_BRIDGE": "1", "FAKE_MODEL_URL": f"http://127.0.0.1:{self.fake_port}",
                    "FAKE_CLAUDE_LOG": str(self.out / "fake-claude.jsonl")})
        if os.environ.get("PASS_COMPOSITE"):
            env.pop("WEBKIT_DISABLE_COMPOSITING_MODE")
        self.env = env
        self.track.add(self.fake.pid)
        port = free_port()
        self.driver, self.display = start_driver(port, env, self.out / "host.log")
        self.track.add(self.driver.pid)
        if record:
            disp, _, xauth = self.display.partition(" ")
            renv = {**os.environ, "DISPLAY": disp, **({"XAUTHORITY": xauth} if xauth else {})}
            self.rec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-framerate", os.environ.get("PASS_FPS", "10"), "-video_size", "1440x900",
                                         "-i", disp, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(self.out / "pass.mp4")],
                                        env=renv, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=(self.out / "ffmpeg.log").open("ab"))
            self.rec_t0 = time.time()
            self.track.add(self.rec.pid)
        self.wd = WD(port)
        self.wd.new_session(self.app, [], timeout=180)
        return self.wd

    def t(self) -> float:
        """seconds into the video"""
        return time.time() - getattr(self, "rec_t0", time.time())

    def close(self) -> None:
        if self.wd:
            self.wd.quit()
        if self.rec and self.rec.poll() is None:
            try:
                self.rec.stdin.write(b"q"); self.rec.stdin.flush(); self.rec.wait(20)  # type: ignore[union-attr]
            except Exception:
                self.rec.kill()
        stop(self.driver)
        stop(self.fake)
        (self.out / 'procs.jsonl.stop').touch()
        try: self.procs.wait(5)
        except Exception: pass
        left = self.track.stop_all()
        print("pids left:", left, flush=True)
        if getattr(self, "small_mount", None):
            subprocess.run(["umount", "-l", str(self.small_mount)], check=False)
        if os.environ.get("PASS_CLEAN"):  # the home goes with the run (its unpacked runtime is about 0.5 GB)
            shutil.rmtree(self.root, ignore_errors=True)
