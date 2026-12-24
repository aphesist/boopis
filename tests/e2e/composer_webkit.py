from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path

from dock_webkit import DEFAULT_DIST, Page
from started import FAILED, Started, once_more_after_a_panic

INSIDE = "COMPOSER_WEBKIT_SCREEN"
LETTER_MS = 90
PATIENCE_S = 6
SESSION = ".ss-composer .k7-composer__text"
BOT = ".bt-room .k7-composer__text, #hx-view-bots .bt-composer .k7-composer__text"
ROOM = ".bt-group .k7-composer__text"
DOCK = "#hx-dock .k7-composer__text"
SEEN = (
    "const seen = (s) => [...document.querySelectorAll(s)]"
    ".find((e) => e.getBoundingClientRect().width > 0 && e.checkVisibility({visibilityProperty: true}));"
)


def xdo(*args: object) -> str:
    return subprocess.run(["xdotool", *map(str, args)], check=True, capture_output=True, text=True).stdout


class Person:
    def __init__(self, page: Page, stills: Path | None) -> None:
        self.page = page
        self.stills = stills
        self.rows: list[tuple[str, bool, object]] = []
        self.origin = (0, 0)

    def check(self, what: str, read: Callable[[], object], want: object) -> None:
        got = read()
        until = time.monotonic() + PATIENCE_S
        while got != want and time.monotonic() < until:
            time.sleep(0.1)
            got = read()
        ok = got == want
        self.rows.append((what, ok, got))
        if not ok:
            FAILED.append(what)
        print(
            ("ok    " if ok else "FAIL  ") + what + ("" if ok else f": {got!r}, not {want!r}"),
            flush=True,
        )
        if self.stills:
            name = f"{len(self.rows):02d}.png"
            grab = [
                "ffmpeg",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "x11grab",
                "-video_size",
                "1280x800",
            ]
            subprocess.run(
                [
                    *grab,
                    "-i",
                    os.environ["DISPLAY"],
                    "-frames:v",
                    "1",
                    str(self.stills / name),
                ],
                check=True,
            )

    def open(self, query: str) -> None:
        self.page.open(query)
        self.page.run(
            "__hx.dock().timeScale(1); window.__at = null;"
            "addEventListener('mousemove', (e) => { window.__at = [e.clientX, e.clientY]; }, true);"
        )
        xdo("windowfocus", xdo("search", "--onlyvisible", "--name", ".").split()[-1])
        for x in (600, 601):
            xdo("mousemove", x, 400)
            time.sleep(0.3)
        at = self.page.run("return window.__at")
        self.origin = (601 - at[0], 400 - at[1])

    def click(self, selector: str, wait: float = 0.4) -> None:
        until = time.monotonic() + PATIENCE_S
        while time.monotonic() < until and not self.page.run(SEEN + "return !!seen(arguments[0])", selector):
            time.sleep(0.1)
        x, y = self.page.run(
            SEEN + "const e = seen(arguments[0]); e.scrollIntoView({block: 'nearest'});"
            "const r = e.getBoundingClientRect(); return [r.left + Math.min(24, r.width / 2), r.top + r.height / 2]",
            selector,
        )
        xdo("mousemove", int(x + self.origin[0]), int(y + self.origin[1]))
        time.sleep(0.1)
        xdo("click", 1)
        time.sleep(wait)

    def type(self, text: str) -> None:
        xdo("type", "--delay", LETTER_MS, text)
        time.sleep(0.4)

    def keys(self, *names: str) -> None:
        for name in names:
            xdo("key", name)
            time.sleep(0.12)
        time.sleep(0.25)

    def clear(self, box: str) -> None:
        self.click(box)
        self.keys("ctrl+a", "BackSpace")

    def text(self, box: str) -> str:
        return self.page.run(
            SEEN + "return seen(arguments[0]).textContent.replaceAll('\\u00a0', ' ')",
            box,
        )

    def chips(self, box: str) -> list[str]:
        return self.page.run(
            SEEN
            + "return [...seen(arguments[0]).querySelectorAll('[data-kit~=InlineChip]')].map((c) => c.dataset.words)",
            box,
        )

    def menu(self) -> list[str]:
        return self.page.run(
            "return [...document.querySelectorAll('.k7-menu.is-in .k7-mrow__name')].map((x) => x.textContent.trim())"
        )

    def says(self, box: str) -> str | None:
        return self.page.run(
            SEEN + "const t = seen(arguments[0]), c = getComputedStyle(t, '::before').content;"
            "return c === 'none' ? null : t.dataset.placeholder",
            box,
        )


def typing(p: Person, where: str, box: str, name: str) -> None:
    p.clear(box)
    p.check(
        f"{where}: emptied, it says its placeholder again",
        lambda: bool(p.says(box)),
        True,
    )
    p.type("hey @" + name[:3])
    p.check(
        f"{where}: the letters after the @ follow it",
        lambda: p.text(box),
        "hey @" + name[:3],
    )
    p.check(f"{where}: the list narrows to what is typed", p.menu, [name])
    p.keys("Return")
    p.check(
        f"{where}: Enter picks, and the caret is after the name",
        lambda: p.text(box),
        f"hey @{name} ",
    )
    p.type("thanks")
    p.check(f"{where}: typing goes on", lambda: p.text(box), f"hey @{name} thanks")


def room(p: Person) -> None:
    p.clear(ROOM)
    p.type("hey @")
    p.keys("Down", "Down", "Return")
    p.check("the arrows pick the second row", lambda: p.text(ROOM), "hey @nina ")
    p.type("and @ka")
    p.click(".k7-menu.is-in [data-kit~=MenuRow]")
    p.check(
        "the pointer picks a second mention",
        lambda: p.text(ROOM),
        "hey @nina and @kai ",
    )
    p.check("both are chips", lambda: p.chips(ROOM), ["@nina", "@kai"])
    p.type("ok")
    p.check(
        "typing goes on after the pointer's pick",
        lambda: p.text(ROOM),
        "hey @nina and @kai ok",
    )
    p.keys(*["BackSpace"] * 4)
    p.check(
        "one Backspace takes the whole chip",
        lambda: (p.text(ROOM), p.chips(ROOM)),
        ("hey @nina and ", ["@nina"]),
    )
    p.keys("ctrl+a", "ctrl+x")
    p.type("mail jo@example.org @ka")
    p.keys("Escape")
    p.check(
        "Escape keeps the text and closes the list",
        lambda: (p.text(ROOM), p.menu()),
        ("mail jo@example.org @ka", []),
    )
    p.type("i ok")
    p.check(
        "the word goes on after Escape",
        lambda: (p.text(ROOM), p.menu()),
        ("mail jo@example.org @kai ok", []),
    )
    p.keys("ctrl+a", "ctrl+x", "ctrl+v")
    p.type("!")
    p.check(
        "pasted text with an @ stays as it was",
        lambda: (p.text(ROOM), p.menu()),
        ("mail jo@example.org @kai ok!", []),
    )
    p.clear(ROOM)
    p.type("read")
    p.click(".bt-group [data-plus]")
    p.check("a file added after a word stands apart, at the caret", lambda: p.text(ROOM)[:6], "read @")
    p.clear(ROOM)
    p.type("hello")
    p.click(".bt-group [data-line=members]")
    p.check(
        "the members button starts a mention at the caret",
        lambda: p.text(ROOM),
        "hello @",
    )
    p.type("nin")
    p.check("and its list narrows", p.menu, ["nina"])
    p.keys("Return")
    p.type("go")
    p.keys("Return")
    p.check("Enter sends, and the text is empty", lambda: p.text(ROOM), "")
    p.type("next")
    p.check(
        "the next message is typed at once, while the room works",
        lambda: p.text(ROOM),
        "next",
    )
    sent = "return [...document.querySelectorAll('.bt-group .bt-request')].at(-1).innerText.replaceAll('\\n', '')"
    p.check("the sent message shows the name", lambda: p.page.run(sent), "hello nina go")


def main() -> int:
    ap = argparse.ArgumentParser(
        description="Write in the composer as a person does: xdotool's keys and pointer, in a real WebKitGTK."
    )
    ap.add_argument("--dist", type=Path, default=DEFAULT_DIST)
    ap.add_argument("--stills", type=Path, help="keep a still of the window after every check here")
    args = ap.parse_args()
    missing = [x for x in ("xvfb-run", "xdotool", "WebKitWebDriver") if not shutil.which(x)]
    if missing or not (args.dist / "index.html").exists():
        print(f"needs {', '.join(missing) or f'a build in {args.dist}'}", file=sys.stderr)
        return 3
    if INSIDE not in os.environ:
        os.environ[INSIDE] = "1"
        screen = ["xvfb-run", "-a", "-s", "-screen 0 1440x900x24"]
        started = Started()
        try:
            return started.run([*screen, sys.executable, *sys.argv]).wait()
        finally:
            started.stop()
    if args.stills:
        args.stills.mkdir(parents=True, exist_ok=True)
    page = Page(args.dist, None, own_screen=False)
    p = Person(page, args.stills)
    try:
        p.open("fixture=groups&fixture=paper-past")
        typing(p, "a session", SESSION, "nina")
        p.clear(SESSION)
        p.type("/co")
        p.check(
            "a session: a command's letters follow the /",
            lambda: p.text(SESSION),
            "/co",
        )
        p.clear(SESSION)
        p.click("#hx-dock .k7-dock__orb[data-bot=nina]", 1)
        typing(p, "the dock", DOCK, "kai")
        p.keys("ctrl+a", "BackSpace", "Escape")
        p.click("#hx-tab-bots", 1)
        p.click("#hx-list-bots [data-value=kai]", 1)
        typing(p, "a bot's chat", BOT, "nina")
        p.click(".bt-group-rows [data-value=room-paper]", 1)
        typing(p, "a room", ROOM, "nina")
        room(p)
    finally:
        page.close()
    bad = [r for r in p.rows if not r[1]]
    print(f"\n{len(p.rows) - len(bad)}/{len(p.rows)} hold")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(once_more_after_a_panic("composer_webkit.py", main))
