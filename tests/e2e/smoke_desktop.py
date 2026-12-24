"""Headless smoke of the packaged desktop app against a real Hermes gateway and the fake model.

    HX_E2E_HERMES_ENV=<spike install> python3 tests/e2e/smoke_desktop.py <boopis.AppImage | app binary> [shot.png]

It starts the stack (``serve_stack.py``), then WebKitWebDriver under Xvfb, which launches the app with the stack's
environment. The app's window loads the UI, the host connects to the gateway, the script clicks "New session", types a
prompt with a scripted reply, and waits for that reply to stream into the conversation.

Two things make that session possible. The app is told to use this Hermes (``BOOPIS_HERMES=existing``): a packaged
app carries its own runtime and would otherwise unpack it and ignore this one. And the stack's home is marked as set up
(``setup-done.json``, which the host's own tests read as "set up"), because the UI shows first-run setup instead of a
session until setup has finished; the first-run flow itself is tested by ``tests/setup_live.rs``. A profile with no
first-run record of the UI's own is welcomed back once ("Welcome to the new boopis", board O-X03): the script leaves
that page through "Keep it on" and goes on; real setup still stops it.

Then, when ``xdotool`` is installed, the window is hidden (unmapped, as a switch of workspace hides it) for
``HX_SMOKE_HIDE`` seconds (30 by default; 0 skips it) while a long reply streams into it, and shown again: the page
must answer a script and draw a frame within ``HX_SMOKE_RETURN_BUDGET`` seconds (10), the reply must be in the
conversation, the web process must still be the same one, and the host must have delivered in batches with the page's
acknowledgements (``gateway_stats``) and heard its heartbeat. The owner's report: a window left on another workspace
came back grey and unresponsive.

Needs ``xvfb-run`` and
``WebKitWebDriver`` (Debian/Ubuntu: ``webkit2gtk-driver``). Exit 0 on success, 3 when a prerequisite is missing.
Everything it starts is stopped on the way out.
"""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from started import Browser, LostSession, Started, once_more_after_a_panic, refuse_if_held

HERE = Path(__file__).parent
PORT = 4455
SETUP_DONE = HERE / "setup-done.json"  # what the host's setup leaves in a home it has finished with
REPLY = "Hello from the fake model, streamed through the host."
# the composer's text field that is displayed now, as an element for the driver (null while none is)
SHOWN_COMPOSER = (
    "return [...document.querySelectorAll('.ss-view .k7-composer__text')]"
    ".find((e) => e.getClientRects().length) || null"
)


def call(method: str, path: str, body: object | None = None, timeout: float = 60) -> dict:
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}{path}",
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path}: HTTP {e.code} {e.read().decode(errors='replace')[:400]}") from None


def wait_for(fn, what: str, timeout: float = 60.0):
    end = time.time() + timeout
    last: object = None
    while time.time() < end:
        try:
            got = fn()
            if got:
                return got
        except Exception as e:  # the page is still loading
            last = e
            if "invalid session id" in str(e):
                raise LostSession(f"the driver lost its session, waiting for {what} ({e})") from None
        time.sleep(0.4)
    raise SystemExit(f"timed out waiting for {what} ({last})")


def dump_logs(home: Path, keep: int = 3000) -> None:
    """Prints the tail of every log under the Hermes home, for a failure's report."""
    for log in sorted(home.rglob("*.log"))[:12]:
        with contextlib.suppress(OSError):
            tail = log.read_bytes()[-keep:].decode(errors="replace")
            print(f"--- {log.relative_to(home)} (last {keep} bytes)", tail, sep="\n")


def print_web_view_record(home: Path) -> None:
    for record in home.rglob("diagnostics/webview-health.json"):
        with contextlib.suppress(OSError):
            print("--- what the app recorded of its web view", record.read_text()[-3000:], sep="\n", flush=True)


# The only plugin a fresh private home holds: boopis's own. Everything else comes through boopis's store, when the user
# picks it (ADR-0023, amendment of 28 November 2026), so nothing the engine fetched by itself may be there.
OWN_PLUGINS = frozenset({"boopis"})


def foreign_plugins(home: Path) -> list[str]:
    """What the engine installed into ``home`` on its own: a plugin folder or an enabled/configured plugin that is not
    boopis's, and any venv rebuild its package manager recorded (the 28 November 2026 failure: the engine read the live
    plugin catalogue at a fresh home's start, installed every entry marked ``default``, rewrote ``config.yaml`` and
    rebuilt the venv). Empty when the home is clean."""
    from ruamel.yaml import YAML

    found: list[str] = []
    plugins = home / "plugins"
    if plugins.is_dir():
        found += [f"plugins/{p.name}" for p in sorted(plugins.iterdir()) if p.name not in OWN_PLUGINS]
    cfg = home / "config.yaml"
    if cfg.is_file():
        section = (YAML(typ="safe").load(cfg.read_text()) or {}).get("plugins") or {}
        listed = {str(n) for n in section.get("enabled") or []} | {str(n) for n in section.get("entries") or {}}
        found += [f"config.yaml plugins: {n}" for n in sorted(listed - OWN_PLUGINS)]
    for receipt in sorted((home / "logs" / "update_receipts").glob("pm_*.json")):
        rebuilt = (json.loads(receipt.read_text()).get("venv_rebuild") or {}).get("ok")
        if rebuilt:
            found.append(f"{receipt.name}: the venv was rebuilt")
    return found


def main() -> int:
    if len(sys.argv) < 2 or not shutil.which("xvfb-run") or not shutil.which("WebKitWebDriver"):
        print("usage: smoke_desktop.py <app> [shot.png]; needs xvfb-run and WebKitWebDriver", file=sys.stderr)
        return 3
    app = str(Path(sys.argv[1]).resolve())
    shot = sys.argv[2] if len(sys.argv) > 2 else None
    refuse_if_held(PORT)
    started = Started()
    runtime = tempfile.mkdtemp(prefix="hx-run-")
    try:
        return smoke(app, shot, started, runtime)
    finally:
        started.stop()
        shutil.rmtree(runtime, ignore_errors=True)


def smoke(app: str, shot: str | None, started: Started, runtime: str) -> int:
    stack = started.run(
        # the app starts the engine itself, as it does for a person: its gateway then holds the app's secret and
        # host-ops channels, which the main bot's proposal needs (ADR-0066)
        [sys.executable, str(HERE / "serve_stack.py"), "--governed-default", "--app-gateway"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    sid = None
    browser: Browser | None = None
    try:
        line = stack.stdout.readline()  # type: ignore[union-attr]
        if not line:
            print("no Hermes install: set HX_E2E_HERMES_ENV", file=sys.stderr)
            return 3
        info = json.loads(line)
        marker = Path(info["home"]) / "boopis" / "setup.json"
        marker.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SETUP_DONE, marker)
        os.chmod(runtime, 0o700)
        env = {
            **os.environ,
            **info["env"],
            "BOOPIS_HERMES": "existing",
            "XDG_RUNTIME_DIR": runtime,
            "GDK_BACKEND": "x11",
            "APPIMAGE_EXTRACT_AND_RUN": "1",
            "TAURI_WEBVIEW_AUTOMATION": "true",
            "WEBKIT_DISABLE_COMPOSITING_MODE": "1",
            "LIBGL_ALWAYS_SOFTWARE": "1",
            "RUST_LOG": "info",
            # a computer with no container runtime: the first run's place is then the one a person without one gets
            "PATH": without_runtimes(info["env"].get("PATH", os.environ.get("PATH", "")), Path(runtime) / "bin"),
        }
        display_file = Path(runtime) / "display"
        browser = Browser(
            started,
            [
                "xvfb-run",
                "-a",
                "-s",
                "-screen 0 1440x900x24",
                "sh",
                "-c",
                f'echo "$DISPLAY $XAUTHORITY" > {display_file}; exec WebKitWebDriver --port={PORT}',
            ],
            "boopis",
            env,
        )
        wait_for(lambda: call("GET", "/status").get("value", {}).get("ready") is not None, "the web driver")
        caps = {"capabilities": {"alwaysMatch": {"webkitgtk:browserOptions": {"binary": app, "args": []}}}}
        sid = call("POST", "/session", caps)["value"]["sessionId"]
        s = f"/session/{sid}"

        def find(css: str) -> str | None:
            v = call("POST", f"{s}/element", {"using": "css selector", "value": css})["value"]
            return next(iter(v.values())) if isinstance(v, dict) and v else None

        def text() -> str:
            return call("POST", f"{s}/execute/sync", {"script": "return document.body.innerText", "args": []})["value"]

        # the app starts the engine itself (`--app-gateway`): a cold start of its gateway comes first
        wait_for(lambda: find("#hx-btn-new"), "the UI to load (the host connected to Hermes)", 180)
        browser.look()
        print("ui loaded; connected to the gateway")
        project = Path(info["env"].get("HOME", str(Path.home()))) / "projects" / "calc"
        project.mkdir(parents=True, exist_ok=True)
        by_hand = shutil.which("xdotool") is not None
        if not by_hand:
            remember = {"v": 1, "folder": "~/projects/calc"}
            keep = "localStorage.setItem('hx.v7.sessionLaunch', arguments[0]); location.reload()"
            call("POST", f"{s}/execute/sync", {"script": keep, "args": [json.dumps(remember)]})
            time.sleep(3)
            wait_for(lambda: find("#hx-btn-new"), "the UI to load again", 60)
        # The sidebar button may sit in a collapsed rail at this window size: click it from the page, as a user's
        # pointer or the keyboard shortcut would.
        call("POST", f"{s}/execute/sync", {"script": "document.querySelector('#hx-btn-new').click()", "args": []})

        def shown(css: str) -> bool:
            try:
                return find(css) is not None
            except RuntimeError:  # no such element
                return False

        welcome_left = False

        def composer_or_setup() -> str | None:
            nonlocal welcome_left
            # the launch wait (a slow first look at the host: an engine being started) is not setup: it goes by itself
            if shown(".hx-first-run[data-fr-launch]"):
                return None
            if shown(".hx-first-run"):  # the UI holds back the session until setup has finished
                # not setup: a profile that predates the first-run record is welcomed back once (board O-X03); leave it
                # through its "Keep it on" (writes only the draft-reading setting), the page stays until the shell draws
                if (
                    not welcome_left
                    and shown(".hx-first-run [data-fr-new]")
                    and shown('.hx-first-run [data-setup="keep"]')
                ):
                    call(
                        "POST",
                        f"{s}/execute/sync",
                        {"script": "document.querySelector('.hx-first-run [data-setup=\"keep\"]').click()", "args": []},
                    )
                    welcome_left = True
                    print("the welcome-back page was shown; left through Keep it on")
                    return None
                if not welcome_left:
                    why = invoke(s, "setup_check", refused=True)
                    raise SystemExit(f"first-run setup is showing instead of a session ({why}): {text()[:200]!r}")
                return None  # leaving: the page goes when the shell has drawn
            # The composer that shows. A session that has not started is the new session's screen with a composer of
            # its own (board S17, `.ss-new__composer`); the started session's (`.ss-composer`, boards S20 and S23) is
            # not displayed until the first message, and a driver cannot type into what is not displayed.
            v = call("POST", f"{s}/execute/sync", {"script": SHOWN_COMPOSER, "args": []})["value"]
            return next(iter(v.values())) if isinstance(v, dict) and v else None

        composer = wait_for(composer_or_setup, "the composer", 180)
        if by_hand:
            pick_project(s, display_file, project)
            composer = wait_for(composer_or_setup, "the composer, with a project", 30)
        # a word before the directive: a typed "@" at the text's start opens the composer's mention list, which the
        # app's own gateway now fills (the main bot is a teammate from the first start) and which swallows the keys
        call("POST", f"{s}/element/{composer}/value", {"text": f"go@@reply {REPLY}@@"})

        def agent_text() -> str:  # the agent's prose only: the user's own message also holds the directive
            script = "return Array.from(document.querySelectorAll('.ui-prose')).map((p) => p.innerText).join(' | ')"
            return call("POST", f"{s}/execute/sync", {"script": script, "args": []})["value"]

        try:
            wait_for(lambda: REPLY in agent_text(), "the streamed reply in the conversation", 90)
        except SystemExit:
            # Say what the stack and the window were doing: a bare timeout is all a runner's log would hold.
            with contextlib.suppress(Exception):
                print("--- the window's text:", text().strip()[:1500], sep="\n")
            with contextlib.suppress(Exception):
                if shot:  # the window as it was, for the job's artifact
                    import base64

                    Path(shot).write_bytes(base64.b64decode(call("GET", f"{s}/screenshot")["value"]))
            dump_logs(Path(info["home"]))
            raise
        assert "proration" not in text(), "no mock draft or mock data in the live window"
        time.sleep(1)
        print("streamed reply seen in the window:", REPLY)
        hide_and_return(s, display_file, agent_text)
        try:
            onboarding(s, Path(info["home"]))
        except (AssertionError, SystemExit):
            dump_logs(Path(info["home"]))
            raise
        try:
            new_bot(s, Path(info["home"]))
        except (AssertionError, SystemExit):
            with contextlib.suppress(Exception):
                print("--- the window's text:", text().strip()[:1500], sep="\n")
            dump_logs(Path(info["home"]))
            raise
        # A fresh first start, a whole session and a hide later: the engine has installed no plugin of its own accord.
        foreign = foreign_plugins(Path(info["home"]))
        assert not foreign, f"the engine installed plugins by itself into the private home: {foreign}"
        print("no plugin outside boopis's own was installed into the home")
        if shot:
            png = call("GET", f"{s}/screenshot")["value"]
            import base64

            Path(shot).write_bytes(base64.b64decode(png))
            print("screenshot:", shot)
        return 0
    except BaseException as e:
        if browser:
            print("--- the processes under test", browser.state(), sep="\n", flush=True)
            print_web_view_record(Path(info["env"].get("HOME", str(Path.home()))))
            browser.raise_panic(e)
        raise
    finally:
        if sid:
            with contextlib.suppress(Exception):
                call("DELETE", f"/session/{sid}")


def pick_project(s: str, display_file: Path, project: Path) -> None:
    display, _, auth = display_file.read_text().strip().partition(" ")
    env = {**os.environ, "DISPLAY": display, **({"XAUTHORITY": auth} if auth else {})}

    def tool(*args: str) -> str:
        return subprocess.run(["xdotool", *args], env=env, capture_output=True, text=True, check=False).stdout

    def named() -> bool:
        script = "return document.querySelector('.ss-new__h')?.textContent ?? ''"
        return project.name in call("POST", f"{s}/execute/sync", {"script": script, "args": []})["value"]

    before = set(tool("search", "--onlyvisible", "--name", ".").split())
    press = "document.querySelector('[data-launch=\"folder\"]').click()"
    call("POST", f"{s}/execute/sync", {"script": press, "args": []})
    opened = wait_for(
        lambda: set(tool("search", "--onlyvisible", "--name", ".").split()) - before, "the folder dialog", 20
    )
    tool("windowfocus", "--sync", max(opened))
    tool("key", "ctrl+l")
    time.sleep(0.5)
    tool("type", "--delay", "15", str(project))
    time.sleep(0.5)
    tool("key", "Return")
    wait_for(named, "the picked project in the window", 20)
    print("a project under the home folder was picked in the system's dialog")


def invoke(s: str, command: str, args: dict | None = None, timeout: float = 240, refused: bool = False) -> object:
    """One host command from the window's page, as the app's own code calls it (``__TAURI_INTERNALS__.invoke``).
    With ``refused`` the host's refusal is returned as ``{"err": message}`` instead of ending the run."""
    call("POST", f"{s}/timeouts", {"script": int(timeout * 1000)})
    script = (
        "const done = arguments[arguments.length - 1];"
        "window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1])"
        ".then((v) => done({ok: v === undefined ? null : v}),"
        " (e) => done({err: (e && (e.message || e.code)) ? String(e.message || e.code) : JSON.stringify(e)}));"
    )
    got = call("POST", f"{s}/execute/async", {"script": script, "args": [command, args or {}]}, timeout=timeout + 30)[
        "value"
    ]
    if refused and isinstance(got, dict) and "err" in got:
        return got
    if not isinstance(got, dict) or "ok" not in got:
        raise SystemExit(f"{command} failed: {got}")
    return got["ok"]


def without_runtimes(path: str, into: Path) -> str:
    """A ``PATH`` with every program of ``path`` and no container runtime: a computer on which Docker and Podman are not
    installed, whatever this runner has. Links only; nothing is copied or changed."""
    into.mkdir(parents=True, exist_ok=True)
    for d in path.split(os.pathsep):
        with contextlib.suppress(OSError):
            for e in os.scandir(d):
                if e.name not in ("docker", "podman") and not (into / e.name).exists():
                    (into / e.name).symlink_to(e.path)
    return str(into)


def main_bot(home: Path) -> dict | None:
    """The main bot's record and whether its home has the boopis plugin enabled, once the app made and prepared it."""
    from ruamel.yaml import YAML

    bot = home / "profiles" / "boopis"
    try:
        record = json.loads((bot / "boopis" / "bot.json").read_text())
        cfg = YAML(typ="safe").load((bot / "config.yaml").read_text()) or {}
    except (OSError, ValueError):
        return None
    enabled = "boopis" in [str(n) for n in ((cfg.get("plugins") or {}).get("enabled") or [])]
    skill = (bot / "skills" / "boopis-team" / "SKILL.md").is_file()
    return record if record.get("main") is True and enabled and skill else None


def onboarding(s: str, home: Path) -> None:
    """The first run's bot part against the real host (ADR-0066): a fresh first start made the main bot; the host says
    onboarding-v1; each answer is kept; propose is a turn of the main bot whose plan is in the plans list."""
    record = wait_for(lambda: main_bot(home), "the main bot, made and prepared at the first start", 180)
    print("the main bot was made at the first start:", record.get("look"))
    assert "onboarding-v1" in invoke(s, "host_capabilities")
    for step, value in (("name", "Sam Rivera"), ("bots", "todo")):
        invoke(s, "onboarding_answer", {"step": step, "value": value})
    # no container runtime here: This computer cannot take a bot yet, and working directly is never offered (ADR-0067)
    places = invoke(s, "onboarding_places")
    assert [p["id"] for p in places] == ["container"] and places[0]["state"] == "needs_runtime", places
    refused = invoke(s, "onboarding_answer", {"step": "place", "value": "here"}, refused=True)
    assert "err" in refused, refused
    refused = invoke(s, "onboarding_answer", {"step": "place", "value": "container"}, refused=True)
    assert "err" in refused, refused
    kept = invoke(s, "onboarding_state")
    assert kept["answers"]["name"] == "Sam Rivera" and kept["answers"].get("place") is None, kept
    assert kept["bots"] == "todo", kept
    # the list: This computer first and needing a runtime; working directly is hidden and the fallback, with the default
    listed_places = invoke(s, "places_list")
    box = listed_places[0]
    assert box["id"] == "container" and box["label"] == "This computer" and box["state"] == "needs_runtime", (
        listed_places
    )
    here = next(p for p in listed_places if p["id"] == "here")
    assert here["hidden"] is True and here["default"] is True and here["state"] == "ready", listed_places
    time.sleep(3)  # the gateway loads the main bot's plugin after its preparation
    plan = invoke(s, "onboarding_propose", {"goals": ["Code and reviews"]}, timeout=300)
    assert isinstance(plan, str) and len(plan) == 64, plan
    listed = invoke(s, "team_plans_list", {"all": True})["plans"]
    mine = [p for p in listed if p["plan_hash"] == plan]
    assert mine and mine[0]["state"] == "proposed", listed
    assert invoke(s, "onboarding_state")["answers"]["goals"] == ["Code and reviews"]
    offer = invoke(s, "onboarding_connector")
    assert offer is None or offer["id"], offer
    print("the main bot proposed plan", plan[:12], "for the onboarding; the connector offered:", offer)


def new_bot(s: str, home: Path) -> None:
    """New bot against the real host and engine (the owner, 29 November 2026; 4 December: a popup first): + opens a
    popup with a rolled name and look, and Create makes the bot as named and opens its chat on the first card; the next
    two cards come from the bot's own model (the fake model's interview script, through the plugin's
    ``bots.interview``); the answers are saved as its description and instructions; then it replies."""
    from fake_model_server import (
        INTERVIEW_NEXT,
        INTERVIEW_PROFILE,
        INTERVIEW_READY,
        INTERVIEW_STYLE,
    )
    from ruamel.yaml import YAML

    def js(script: str, *args: object):
        return call("POST", f"{s}/execute/sync", {"script": script, "args": list(args)})["value"]

    def choose(label: str) -> bool:
        return bool(
            js(
                "const cards = [...document.querySelectorAll('.bt-iv [data-iv]:not([data-state=\"answered\"])')];"
                "const c = [...(cards.at(-1)?.querySelectorAll('.k7-ask__choice') ?? [])]"
                ".find((x) => x.querySelector('.k7-ask__label')?.textContent === arguments[0]);"
                "c?.click(); return !!c;",
                label,
            )
        )

    def card(i: int) -> str | None:
        return js(f"return document.querySelector('.bt-iv [data-iv=\"{i}\"] .k7-ask__title')?.textContent ?? null")

    js('document.querySelector(\'[role="tab"][data-value="bots"]\')?.click(); return true')
    time.sleep(1)
    js("document.querySelector('#hx-btn-new').click(); return true")
    wait_for(
        lambda: js("return !!document.querySelector('.k7-menu[data-floating] [data-value=\"bot\"]')"),
        "the + menu",
        20,
    )
    js("document.querySelector('.k7-menu[data-floating] [data-value=\"bot\"]').click(); return true")
    # the popup comes first: the orb, a rolled name in focus, the look; nothing is made until Create
    popup = wait_for(
        lambda: js(
            "const d = document.querySelector('#hx-new-bot'), n = d?.querySelector('[data-new-name]');"
            "return d?.open && n && n.value && document.activeElement === n ? n.value : null"
        ),
        "the New bot popup",
        20,
    )
    assert js("return !!document.querySelector('.bt-iv')") is False
    js("document.querySelector('#hx-new-bot [data-go]').click(); return true")
    assert wait_for(lambda: card(0), "the new bot's first card", 120) == "What should I help with most?"
    name = js("return document.querySelector('.bt-iv [data-iv-name]').textContent")
    assert name == popup, (name, popup)
    assert js("return !document.querySelector('#hx-new-bot')?.open") is True

    def made() -> str | None:
        return js(
            "const r = document.querySelector('.bt-rows [data-kit~=\"ListRow\"][aria-current]');"
            "return r && r.dataset.value !== '__draft' ? r.dataset.value : null"
        )

    bot = wait_for(made, "the new bot made and its row adopted", 120)
    print("new bot made at once:", name, "as", bot)
    time.sleep(4)  # the gateway loads the new bot's plugin after its preparation
    assert choose("Research and summaries")
    # the model's cards where the engine reaches the bot's model for a side call; the fixed cards where it does not
    # (this stack's provider takes its address from the environment, which the engine's side calls do not read; the
    # model's path itself is test_bot_home_e2e.py's): either way the interview goes on and the answers are saved
    second = wait_for(lambda: card(1), "the second card", 60)
    assert second in (INTERVIEW_NEXT["ask"], "What do you research most?"), second
    assert choose("Work topics")
    third = wait_for(lambda: card(2), "the third card", 60)
    assert third in (INTERVIEW_STYLE["ask"], "What tone should I use?"), third
    assert choose(INTERVIEW_STYLE["choices"][0] if third == INTERVIEW_STYLE["ask"] else "Warm and friendly")
    print("the interview's cards:", "the model's" if second == INTERVIEW_NEXT["ask"] else "the fixed ones")
    profile = home / "profiles" / bot
    wanted = (INTERVIEW_PROFILE["description"], "Helps with research and summaries")

    def saved() -> str | None:
        try:
            soul = (profile / "SOUL.md").read_text()
            meta = YAML(typ="safe").load((profile / "profile.yaml").read_text()) or {}
        except (OSError, ValueError):
            return None
        said = str(meta.get("description") or "")
        return said if said in wanted and "research" in soul.lower() else None

    description = wait_for(saved, "the description and instructions saved in the bot's profile", 60)
    assert len(description.split()) <= 8, description
    wait_for(
        lambda: INTERVIEW_READY in js("return document.querySelector('.bt-log')?.innerText ?? ''"),
        "the bot's first reply",
        120,
    )
    print("the interview saved", repr(description), "and", bot, "replied")


def hide_and_return(s: str, display_file: Path, agent_text) -> None:
    """Hide the window while a long reply streams, show it again, and check it came back alive (see the docstring)."""
    seconds = float(os.environ.get("HX_SMOKE_HIDE", "30"))
    budget = float(os.environ.get("HX_SMOKE_RETURN_BUDGET", "10"))
    if seconds <= 0:
        return
    if not shutil.which("xdotool"):
        print("xdotool is not installed: the hidden-window check is skipped")
        return
    # xvfb-run guards its server with a cookie: xdotool needs the display and the cookie's file
    display, _, auth = display_file.read_text().strip().partition(" ")
    xenv = {**os.environ, "DISPLAY": display, **({"XAUTHORITY": auth} if auth else {})}

    def js(script: str, timeout: float = 120):
        return call("POST", f"{s}/execute/sync", {"script": script, "args": []}, timeout)["value"]

    def ajs(script: str, timeout: float = 120):
        return call("POST", f"{s}/execute/async", {"script": script, "args": []}, timeout)["value"]

    def webprocs() -> set[int]:
        out = subprocess.run(["pgrep", "-f", "WebKitWebProcess"], check=False, capture_output=True, text=True).stdout
        return {int(x) for x in out.split()}

    def search(*how: str) -> list[str]:
        found = subprocess.run(
            ["xdotool", "search", "--onlyvisible", *how], check=False, env=xenv, capture_output=True, text=True
        )
        return found.stdout.split()

    # The window's class is the binary's name; its title may be empty (the window is undecorated). By process last.
    windows = search("--class", "boopis") or search("--classname", "boopis")
    if not windows:
        pids = subprocess.run(["pgrep", "-x", "boopis"], check=False, capture_output=True, text=True).stdout.split()
        windows = [w for pid in pids for w in search("--pid", pid)]
    if not windows:
        raise SystemExit("could not find the app's window to hide")
    before = webprocs()
    # about 700 deltas: the engine streams them at its own pace (tens to hundreds a second on a runner)
    long_reply = "Hidden " + ("streaming while the window is away. " * 240)
    marker = "window-came-back"
    prompt = "go@@reply " + long_reply + marker + "@@"
    # the first turn has ended (the composer no longer says a turn runs), then the long prompt goes in and Enter sends
    # it. The session has started, so its own composer shows now.
    box = ".ss-composer .k7-composer"
    wait_for(
        lambda: js(f"const c = document.querySelector('{box}'); return !!c && !c.hasAttribute('data-running')"),
        "the first turn to end",
        60,
    )
    js(
        f"const c = document.querySelector('{box}__text'); c.focus();"
        f"document.execCommand('insertText', false, {json.dumps(prompt)}); return true;"
    )
    composer = call("POST", f"{s}/element", {"using": "css selector", "value": f"{box}__text"})["value"]
    call("POST", f"{s}/element/{next(iter(composer.values()))}/value", {"text": "\ue007"})
    wait_for(
        lambda: js(f"return !!document.querySelector('{box}[data-running] [data-stop]')") or marker in agent_text(),
        "the long prompt to start a turn",
        30,
    )
    for w in windows:
        subprocess.run(["xdotool", "windowunmap", w], env=xenv, check=False)
    print(f"window hidden for {seconds:.0f} s while a reply of {len(long_reply)} characters streams")
    time.sleep(seconds)
    for w in windows:
        subprocess.run(["xdotool", "windowmap", w], env=xenv, check=False)
    t0 = time.time()
    js("return document.visibilityState")
    answered = time.time() - t0
    ajs("const done = arguments[arguments.length - 1]; requestAnimationFrame(() => done(true));")
    drew = time.time() - t0
    print(f"shown again: a script answered after {answered:.2f} s, a frame was drawn after {drew:.2f} s")
    if drew > budget:
        raise SystemExit(f"the window took {drew:.1f} s to come back (budget {budget:.0f} s)")
    try:
        wait_for(lambda: marker in agent_text(), "the reply streamed while hidden", 180)
    except SystemExit:
        with contextlib.suppress(Exception):
            tail = agent_text()
            print(f"--- the conversation's prose ({len(tail)} characters), its end:", tail[-400:], sep="\n")
        with contextlib.suppress(Exception):
            print(
                "--- the proxy:",
                json.dumps(
                    ajs(
                        "const done = arguments[arguments.length - 1];"
                        "window.__TAURI_INTERNALS__.invoke('gateway_stats', {profile: null})"
                        ".then(done, (e) => done(String(e)));"
                    )
                ),
            )
        raise
    stats = ajs(
        "const done = arguments[arguments.length - 1];"
        "window.__TAURI_INTERNALS__.invoke('gateway_stats', {profile: null})"
        ".then(done, (e) => done({error: String(e)}));"
    )
    print("proxy after the return:", json.dumps(stats))
    if not isinstance(stats, dict) or not stats.get("batches") or stats.get("slow_closed"):
        raise SystemExit(f"the host did not deliver in acknowledged batches: {stats}")
    after = webprocs()
    if before and not (before & after):
        raise SystemExit(f"the web process changed while hidden (before {before}, after {after})")
    print("the window came back alive: same web process, reply in place")


if __name__ == "__main__":
    sys.exit(once_more_after_a_panic("smoke_desktop.py", main))
