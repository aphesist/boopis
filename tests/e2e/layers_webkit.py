"""Opens every layer in WebKitGTK: each is over what opened it, inside the window, and has the keyboard."""

from __future__ import annotations

import argparse
import contextlib
import importlib
import json
import shutil
import sys
import time
from pathlib import Path
from typing import Any

from dock_webkit import DEFAULT_DIST, Page
from started import FAILED, once_more_after_a_panic

HELPERS = (Path(__file__).parent / "layers_page.js").read_text()

SETTINGS = ("general", "sessions", "bots", "models", "approvals", "connectors", "appearance", "keys", "diagnostics")
MENUS = '[aria-haspopup]:not([data-kit~="Mark"][data-mark-kind="feedforward"])'
TIPS = "[data-tip]"
COLUMNS, CELL_W, CELL_H, CAPTION = 5, 480, 300, 18


class Walk:
    def __init__(self, page: Page, sheet: Path | None) -> None:
        self.page, self.sheet, self.rows = page, sheet, []
        self.shots: list[Any] = []
        self.pressed: dict[str, Any] = {}

    def boot(self, query: str) -> None:
        p = self.page
        p.call("POST", f"/session/{p.sid}/url", {"url": f"http://127.0.0.1:{p.http.server_port}/index.html?{query}"})
        for _ in range(80):
            with contextlib.suppress(Exception):
                if p.run("return !!window.__hx && !document.getElementById('hx-app').classList.contains('is-booting')"):
                    break
            time.sleep(0.5)
        else:
            raise SystemExit("the UI did not boot")
        time.sleep(1)
        p.run(HELPERS)

    def key(self, *keys: str, rest: float = 0.45) -> None:
        down = [{"type": "keyDown", "value": k} for k in keys]
        up = [{"type": "keyUp", "value": k} for k in reversed(keys)]
        self.page.call(
            "POST", f"/session/{self.page.sid}/actions", {"actions": [{"type": "key", "id": "k", "actions": down + up}]}
        )
        time.sleep(rest)

    def pointer(self, selector: str, press: bool = True) -> bool:
        at = self.page.run("return window.__at(arguments[0])", selector)
        if not at:
            return False
        time.sleep(0.15)
        self.pressed = self.page.run("return window.__under(arguments[0], arguments[1])", *at)
        acts: list[dict[str, Any]] = [
            {"type": "pointerMove", "duration": 0, "origin": "viewport", "x": at[0], "y": at[1]}
        ]
        if press:
            acts += [{"type": "pointerDown", "button": 0}, {"type": "pointerUp", "button": 0}]
        self.page.call(
            "POST",
            f"/session/{self.page.sid}/actions",
            {"actions": [{"type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"}, "actions": acts}]},
        )
        time.sleep(0.6 if press else 0.9)
        return True

    def note(self, where: str, how: str, seen: dict[str, Any], closes: bool | None = None) -> None:
        ok = bool(seen.get("layer")) and seen["inside"] and seen["over"] and seen["focus"] and closes is not False
        self.rows.append({"where": where, "opened": how, **seen, "closes": closes, "ok": ok})
        if not ok:
            FAILED.append(f"{where} > {how}")
        print(
            ("ok   " if ok else "FAIL ") + f"{where} > {how}: {json.dumps({**seen, 'esc closes it alone': closes})}",
            flush=True,
        )
        if self.sheet:
            self.shots.append((ok, f"{where} > {how}", self.page.shot().resize((CELL_W, CELL_H))))

    def save(self) -> None:
        if not self.sheet or not self.shots:
            return
        image, draw_on = importlib.import_module("PIL.Image"), importlib.import_module("PIL.ImageDraw")
        rows = -(-len(self.shots) // COLUMNS)
        out = image.new("RGB", (COLUMNS * CELL_W, rows * (CELL_H + CAPTION)), (40, 40, 40))
        draw = draw_on.Draw(out)
        for n, (ok, words, shot) in enumerate(self.shots):
            x, y = n % COLUMNS * CELL_W, n // COLUMNS * (CELL_H + CAPTION)
            out.paste(shot, (x, y + CAPTION))
            draw.text((x + 4, y + 3), ("" if ok else "WRONG ") + words, fill=(200, 255, 200) if ok else (255, 120, 120))
        self.sheet.parent.mkdir(parents=True, exist_ok=True)
        out.save(self.sheet, quality=82)

    def name(self) -> str | None:
        return self.page.run("return window.__name(window.__top())")

    def layer(self, where: str, how: str, selector: str) -> bool:
        before = self.name()
        if not self.pointer(selector):
            self.note(where, how, {"layer": None, "why": "the control is not there"})
            return False
        for _ in range(8):
            seen = self.page.run("return window.__judge()")
            if seen.get("layer") != before:
                time.sleep(0.4)
                seen = self.page.run("return window.__judge()")
                break
            time.sleep(0.25)
        if seen.get("layer") == before:
            seen = {"layer": None, "why": "nothing opened", "still open": before, **self.pressed}
        self.note(where, how, seen)
        return bool(seen.get("layer"))

    def leave(self, back: str | None) -> None:
        self.key("\ue00c")
        now = self.name()
        row = self.rows[-1]
        row["closes"] = now == back
        if now != back:
            row["ok"] = False
            FAILED.append(f"{row['where']} > {row['opened']}")
            print(f"FAIL {row['where']} > {row['opened']}: Esc left {now!r}, not {back!r}", flush=True)

    def menus(self, where: str, root: str, skip: tuple[str, ...] = ()) -> None:
        names = self.page.run("return window.__mark(arguments[0], arguments[1])", root, MENUS)
        for i, name in enumerate(names):
            if any(s in name for s in skip):
                continue
            back = self.name()
            if not self.page.run("return !!document.querySelector(arguments[0])", f'[data-walk="{i}"]'):
                self.page.run("return window.__mark(arguments[0], arguments[1])", root, MENUS)
            if self.layer(where, name, f'[data-walk="{i}"]'):
                self.leave(back)

    def tips(self, where: str, root: str, most: int = 4) -> None:
        names = self.page.run("return window.__mark(arguments[0], arguments[1])", root, TIPS)
        for i, name in enumerate(names[:most]):
            self.page.move(2, 2)
            time.sleep(0.8)
            if self.pointer(f'[data-walk="{i}"]', press=False):
                self.note(where, "tooltip of " + name, self.page.run("return window.__tip()"))
        self.page.move(2, 2)

    def settings(self) -> None:
        self.boot("fixture=places")
        self.key("\ue009", ",")
        self.note("app", "Settings", self.page.run("return window.__judge()"))
        for page in SETTINGS:
            if not self.pointer(f"#hx-set-nav-{page}"):
                continue
            where = "Settings, " + page
            self.menus(where, f"#hx-set-{page}")
            self.tips(where, f"#hx-set-{page}")
        self.tips("Settings", "#hx-settings-card > ")

    def computers(self) -> None:
        self.boot("fixture=places")
        self.key("\ue009", ",")
        self.pointer("#hx-set-nav-general")
        where = "Settings, general"
        for how, sel in (
            ("Change where bots work", '[data-computer="change"]'),
            ("Add a server", '[data-computer="server"]'),
            ("Add a computer of yours", '[data-computer="yours"]'),
            ("Update a server", '[data-computer="update"]'),
            ("Remove a server", '[data-computer="remove"]'),
            ("Lend this computer", '[data-set="computer-lend"]'),
        ):
            back = self.name()
            if self.layer(where, how, sel):
                if how in ("Add a server", "Add a computer of yours"):
                    self.tips(how, "dialog[open]:last-of-type", 1)
                self.leave(back)
        if self.layer(where, "Add a server", '[data-computer="server"]'):
            self.key("\ue00c", rest=0)
            if self.layer(where, "Remove a server, pressed straight after Esc", '[data-computer="remove"]'):
                self.leave("Settings")
        if self.layer(where, "Add a server", '[data-computer="server"]'):
            self.type("[data-add=address]", "root@box.example.test")
            self.pointer(".k7-dialog__foot .k7-btn[data-variant=primary]")
            self.note("Add a server", "the password step", self.page.run("return window.__judge()"))
            self.type("[data-add=password]", "made-up")
            self.pointer(".k7-dialog__foot .k7-btn[data-variant=primary]")
            self.note("Add a server", "the setup step", self.page.run("return window.__judge()"))
            time.sleep(4)
            self.note("Add a server", "it is ready", self.page.run("return window.__judge()"))
            self.leave("Settings")
        if self.layer(where, "Add a computer of yours", '[data-computer="yours"]'):
            self.pointer("[data-pair-other]")
            self.note("Add a computer of yours", "its address", self.page.run("return window.__judge()"))
            self.type("[data-pair=name]", "Mac mini")
            self.type("[data-pair=address]", "mac-mini.example.test")
            self.pointer(".k7-dialog__foot .k7-btn[data-variant=primary]")
            time.sleep(1)
            self.note("Add a computer of yours", "the code", self.page.run("return window.__judge()"))
            self.pointer(".k7-dialog__foot .k7-btn[data-variant=primary]")
            time.sleep(1)
            left = self.name()
            self.note(
                "Add a computer of yours",
                "They match, back in Settings",
                self.page.run("return window.__judge()"),
                left == "Settings",
            )

    def type(self, selector: str, words: str) -> None:
        self.pointer(selector)
        acts = [a for c in words for a in ({"type": "keyDown", "value": c}, {"type": "keyUp", "value": c})]
        self.page.call(
            "POST", f"/session/{self.page.sid}/actions", {"actions": [{"type": "key", "id": "k", "actions": acts}]}
        )
        got = self.page.run("return document.querySelector(arguments[0])?.value", selector)
        if got != words:
            self.note("typing", selector, {"layer": None, "why": f"typed {words!r}, the field has {got!r}"})

    def store(self) -> None:
        self.boot("fixture=places")
        self.key("\ue009", "\ue008", "S")
        time.sleep(1.5)
        self.note("app", "Store", self.page.run("return window.__judge()"))
        self.menus("Store", "#hx-store")
        self.tips("Store", "#hx-store")
        if self.pointer('[data-store-open="boopis:release-notes"]'):
            self.menus("Store, an item", "#hx-store")
            self.tips("Store, an item", "#hx-store")
            if self.pointer("[data-store-review]"):
                time.sleep(1.5)
                self.menus("Store, install", "#hx-store")
                self.tips("Store, install", "#hx-store")

    def bot(self) -> None:
        self.boot("fixture=places")
        self.page.run("__hx.setState({tab: 'bots'})")
        time.sleep(1)
        self.page.run("__hx.emit('hx:bot-settings', {id: 'kai', open: true})")
        time.sleep(1.2)
        self.menus("Bot settings", ".bt-sheet")
        self.tips("Bot settings", ".bt-sheet")
        self.key("\ue00c")

    def others(self) -> None:
        self.boot("fixture=places")
        self.page.run("__hx.setState({tab: 'bots'}); __hx.emit('hx:new-bot', {})")
        time.sleep(1.2)
        self.note("app", "New bot", self.page.run("return window.__judge()"))
        self.tips("New bot", "#hx-new-bot")
        self.leave(None)
        self.key("\ue009", "/")
        self.note("app", "Keyboard shortcuts", self.page.run("return window.__judge()"))
        self.leave(None)
        self.key("\ue009", "k")
        self.note("app", "the palette", self.page.run("return window.__judge()"))
        self.leave(None)
        self.menus("the window", "#hx-app", skip=("Settings", "Store", "Search", "details"))

    def notice(self) -> None:
        self.boot("fixture=places")
        self.key("\ue009", ",")
        self.page.run("window.__say()")
        time.sleep(0.6)
        seen = self.page.run("return window.__notice()")
        self.note("Settings", "a notice", seen)
        self.pointer(".k7-notify .k7-btn")
        self.note("Settings", "the notice's Undo", {**seen, "over": bool(self.page.run("return !!window.__undone"))})


PARTS = ("computers", "settings", "store", "bot", "others", "notice")


def main() -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--dist", type=Path, default=DEFAULT_DIST)
    ap.add_argument("--sheet", type=Path)
    ap.add_argument("--only", default=",".join(PARTS))
    ap.add_argument("--size", default="1280x800")
    ap.add_argument("--theme", default="")
    a = ap.parse_args()
    if not shutil.which("xvfb-run") or not shutil.which("WebKitWebDriver"):
        print("xvfb-run and WebKitWebDriver are needed", file=sys.stderr)
        return 3
    page = Page(a.dist, None)
    w, h = (int(v) for v in a.size.split("x"))
    walk = Walk(page, a.sheet)
    try:
        page.call("POST", f"/session/{page.sid}/window/rect", {"width": w, "height": h})
        for part in a.only.split(","):
            getattr(walk, part)()
    finally:
        walk.save()
        page.close()
    bad = [r for r in walk.rows if not r["ok"]]
    print(f"{len(walk.rows)} layers opened, {len(bad)} wrong")
    return 1 if bad or not walk.rows else 0


if __name__ == "__main__":
    sys.exit(once_more_after_a_panic("layers_webkit.py", main))
