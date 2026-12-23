from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from dock_webkit import DEFAULT_DIST, Page

UI = Path(__file__).resolve().parents[2] / "apps/desktop/ui"
HELPERS = (UI / "tests/smoke/follow-page.js").read_text()
OPEN = {
    "chat": "__hx.setState({tab: 'bots'}); __hx.emit('hx:bot-select', {id: 'atlas', from: 'e2e'});",
    "room": "__hx.setState({tab: 'bots'}); document.querySelector('.bt-group-rows > [data-kit~=\"ListRow\"]').click();",
    "session": "const x = __hx.data().sessions.list.get().find((r) => !r.draft && r.id !== 's1');"
    " __hx.emit('hx:session-select', {id: x.id, from: 'e2e'});",
}
REPLIED = {"chat": 10.0, "room": 9.0, "session": 6.0}


def clear(x: dict[str, Any]) -> bool:
    return bool(x["overflow"] and x["seen"] and x["under"] <= 0 and x["left"] <= 2 and not x["jump"])


def walk(page: Page, view: str, theme: str) -> list[tuple[str, bool, object]]:
    def look() -> dict[str, Any]:
        return page.run("return window.__follow.look(arguments[0])", view)

    def act(call: str, wait: float) -> None:
        page.run("window.__follow." + call, view)
        time.sleep(wait)

    page.open(f"fixture=groups&theme={theme}")
    page.run(HELPERS)
    page.run(OPEN[view])
    time.sleep(1)
    act("long(arguments[0])", 0.5)
    opened = look()
    act("send(arguments[0], 'What is left to do?')", REPLIED[view])
    end = look()
    act("send(arguments[0], 'And after that?')", 1)
    act("up(arguments[0], 400)", 0.3)
    away = look()
    time.sleep(REPLIED[view])
    kept = back = look()
    for _ in range(2):
        if back["jump"]:
            act("jump(arguments[0])", 1.2)
            back = look()
    return [
        (f"{view}, {theme}: it stands at its end", clear(opened), opened),
        (
            f"{view}, {theme}: the reply's last line is clear of the composer",
            clear(end) and end["turns"] > opened["turns"],
            end,
        ),
        (
            f"{view}, {theme}: a reader who scrolled up keeps their place and is told",
            away["left"] > 300 and kept["top"] == away["top"] and bool(kept["jump"]),
            [away, kept],
        ),
        (f"{view}, {theme}: the pointer takes them to the end", clear(back), back),
    ]


def main() -> int:
    ap = argparse.ArgumentParser(
        description="In a real WebKitGTK, the reply to a message is seen in a thread longer than the window."
    )
    ap.add_argument("--dist", type=Path, default=DEFAULT_DIST)
    args = ap.parse_args()
    page = Page(args.dist, None)
    rows: list[tuple[str, bool, object]] = []
    try:
        page.call("POST", f"/session/{page.sid}/window/rect", {"width": 960, "height": 640})
        for view, theme in (("chat", "dark"), ("room", "light"), ("session", "dark")):
            rows += walk(page, view, theme)
    finally:
        page.close()
    for name, ok, seen in rows:
        print(("PASS " if ok else "FAIL ") + name + ("" if ok else " " + json.dumps(seen)))
    return 0 if all(ok for _, ok, _ in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
