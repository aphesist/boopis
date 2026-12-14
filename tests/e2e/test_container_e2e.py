"""The bot's computer (docs/specs/bots-computer.md, phases 1 to 3) on a real container runtime, the engine and the fake
model. Skips with the reason without Docker; HX_E2E_REQUIRE_DOCKER=1 fails instead. What each part covers: 2b."""

from __future__ import annotations

import json
import os
import re
import secrets
import select
import shutil
import socket
import struct
import subprocess
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, NoReturn

import pytest
from boopis.control import message as held_words
from fake_model_server import FakeModelServer
from hx_ws_client import GatewayClient
from stack import HermesInstall, HermesStack, run_stack
from test_places_e2e import connect, make_bot, wait_for_plugin

JsonObject = dict[str, Any]
MODEL = "claude-opus-5-5"
HOST_SRC = Path(__file__).resolve().parents[2] / "apps" / "desktop" / "src-tauri" / "src" / "places"
PULL_WAIT = 3600
MAX_UPDATES = 6  # requests for the whole screen, until the strips of the answers cover it


def host_const(file: Path, name: str) -> str:
    """The text of a ``pub const NAME: &str = "...";`` of the host, so the test runs what the host runs."""
    found = re.search(rf'pub const {name}: &str = "((?:[^"\\]|\\.)*)";', file.read_text())
    assert found, f"{name} is not in {file}"
    return found.group(1).replace("\\n", "\n").replace('\\"', '"').replace("\\\\", "\\")


IMAGE = os.environ.get("HX_E2E_CONTAINER_IMAGE") or host_const(HOST_SRC / "mod.rs", "IMAGE")
RELAY = host_const(HOST_SRC / "screen" / "source.rs", "RELAY")


def docker(*args: str, timeout: float = 120, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout, check=check)


def unavailable(why: str) -> NoReturn:
    if os.environ.get("HX_E2E_REQUIRE_DOCKER") == "1":
        pytest.fail(f"this job requires a container runtime: {why}")
    pytest.skip(f"container tests need Docker: {why}")


@pytest.fixture(scope="module")
def runtime() -> str:
    """The container program, once it answers and has the image; skips (or fails, when required) with the reason."""
    if shutil.which("docker") is None:
        unavailable("no `docker` on PATH")
    try:
        up = docker("info", "--format", "{{.ServerVersion}}", timeout=30, check=False)
    except subprocess.TimeoutExpired:
        unavailable("`docker info` did not answer in 30 s")
    if up.returncode != 0:
        unavailable(f"the Docker daemon does not answer ({up.stderr.strip()[:200]})")
    if docker("image", "inspect", IMAGE, check=False).returncode != 0:
        try:
            pulled = docker("pull", IMAGE, timeout=PULL_WAIT, check=False)
        except subprocess.TimeoutExpired:
            unavailable(f"pulling {IMAGE} took over {PULL_WAIT} s")
        if pulled.returncode != 0:
            unavailable(f"{IMAGE} is not here and cannot be pulled ({pulled.stderr.strip()[:200]})")
    return "docker"


@pytest.fixture(scope="module")
def stack(
    runtime: str, hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer
) -> Iterator[HermesStack]:
    assert runtime
    yield from run_stack(hermes_install, stack_root, fake_model.url, {})


@dataclass
class Bot:
    name: str
    project: Path

    def containers(self, *states: str) -> list[str]:
        """The ids of the bot's containers, found as the host finds them: by the engine's labels."""
        out = docker("ps", "-a", "--no-trunc", "-q", *states, *labels(self.name)).stdout
        return out.split()


def labels(name: str) -> list[str]:
    return ["--filter", "label=hermes-agent=1", "--filter", f"label=hermes-profile={name}"]


def place_in_container(stack: HermesStack, bot: Bot, in_project: bool = False) -> None:
    """What ``places::assign`` writes for a container, key by key, through the engine's own CLI in the bot's home.
    ``in_project`` also starts the bot's commands in ``/project`` (see ``bots``)."""
    for key, value in (
        ("terminal.backend", "docker"),
        ("terminal.docker_image", IMAGE),
        ("terminal.docker_volumes", json.dumps([f"{bot.project}:/project"])),
        *([("terminal.cwd", "/project")] if in_project else []),
    ):
        stack.hermes("-p", bot.name, "config", "set", key, value, timeout=120)


def remove_containers(bot: Bot) -> None:
    for cid in bot.containers():
        docker("exec", cid, "chmod", "-R", "a+rwX", "/project", check=False)  # the folder is the test's to delete
        docker("rm", "-f", cid, check=False)


@pytest.fixture(scope="module")
def bots(stack: HermesStack, stack_root: Path) -> Iterator[Callable[..., Bot]]:
    made: list[Bot] = []

    # The policy's workspace is the session's cwd on this machine, so a write to /project counts as outside it and the
    # owner's default rule asks (open question); the hold tests start in /project and write a relative path instead.
    def make(commands: str, in_project: bool = False) -> Bot:
        name = f"ctr{secrets.token_hex(3)}"
        make_bot(stack, name, commands)
        project = stack_root / "projects" / name
        project.mkdir(parents=True)
        bot = Bot(name, project)
        made.append(bot)
        place_in_container(stack, bot, in_project)
        wait_for_plugin(stack, name)
        return bot

    try:
        yield make
    finally:
        for bot in made:
            remove_containers(bot)


def start_turn(gw: GatewayClient, stack: HermesStack, command: str) -> tuple[str, int]:
    """A session of the bot whose model calls ``terminal`` with ``command`` and then replies; the turn is only
    submitted. Returns the session id and where in the event list to look from."""
    created = gw.result(
        "session.create",
        {
            "source": "gui",
            "cwd": str(stack.workdir),
            "request_id": f"req-{time.time_ns()}",
            "model": MODEL,
            "provider": "main",
            "toolsets": ["terminal", "file"],
            "client": {"name": "boopis-e2e", "version": "0"},
        },
        timeout=180,
    )
    sid: str = created["session_id"]
    start = len(gw.events)
    script = f"@@call terminal {json.dumps({'command': command})}@@ @@reply done@@"
    gw.result("prompt.submit", {"session_id": sid, "text": script, "submission_id": f"sub-{time.time_ns()}"})
    return sid, start


def next_event(gw: GatewayClient, sid: str, start: int, *types: str, wait: float = 240) -> tuple[int, JsonObject]:
    at, event = gw.wait_event(lambda e: e.get("session_id") == sid and e.get("type") in types, wait, start)
    return at + 1, event


def answer(gw: GatewayClient, sid: str, card: JsonObject, choice: str) -> None:
    payload = card.get("payload") or {}
    gw.result(
        "approval.respond",
        {
            "session_id": sid,
            "execution_generation": payload.get("execution_generation"),
            "prompt_id": payload.get("prompt_id"),
            "choice": choice,
        },
        timeout=60,
    )


def finish(gw: GatewayClient, sid: str, start: int) -> JsonObject:
    """The turn's end, answering every card ``once`` on the way as the window does."""
    while True:
        start, event = next_event(gw, sid, start, "approval.request", "message.complete")
        if event["type"] == "message.complete":
            return event
        answer(gw, sid, event, "once")


def set_hold(stack: HermesStack, bot: Bot, held: bool) -> None:
    root = connect(stack)
    try:
        root.result("plugin.boopis.control.set", {"name": bot.name, "held": held, "ttl_s": 120}, timeout=60)
    finally:
        root.close()


def test_a_bot_s_tool_call_runs_inside_its_labelled_container_with_the_project_folder(
    stack: HermesStack, bots: Callable[..., Bot]
) -> None:
    bot = bots("allow")
    gw = connect(stack, bot.name)
    try:
        sid, start = start_turn(
            gw, stack, "hostname > /tmp/inside.txt && touch /project/from-container.txt && echo ran > /tmp/ran.txt"
        )
        done = finish(gw, sid, start)
    finally:
        gw.close()
    assert (done.get("payload") or {}).get("status") != "error", done
    ids = bot.containers()
    assert len(ids) == 1, f"one container for the bot, found by the engine's labels: {ids}"
    cid = ids[0]
    inspected = json.loads(docker("inspect", cid).stdout)[0]
    assert inspected["Config"]["Image"] == IMAGE, "the image the host wrote"
    assert inspected["Config"]["Labels"]["hermes-agent"] == "1"
    assert inspected["Config"]["Labels"]["hermes-profile"] == bot.name
    assert any(m["Destination"] == "/project" and m["Source"] == str(bot.project) for m in inspected["Mounts"]), (
        "the project folder is mounted at /project"
    )
    inside = docker("exec", cid, "cat", "/tmp/inside.txt").stdout.strip()
    assert inside == inspected["Config"]["Hostname"] and inside != socket.gethostname(), (
        "the command ran in the container: its hostname is the container's"
    )
    assert docker("exec", cid, "cat", "/tmp/ran.txt").stdout.strip() == "ran"
    assert (bot.project / "from-container.txt").is_file(), "the file written at /project is in the host's folder"


def test_a_call_held_for_a_take_over_waits_at_the_gate_and_runs_after_the_hand_back(
    stack: HermesStack, bots: Callable[..., Bot]
) -> None:
    bot = bots("allow", in_project=True)
    gw = connect(stack, bot.name)
    marker = bot.project / "held.txt"
    try:
        set_hold(stack, bot, True)
        sid, start = start_turn(gw, stack, "echo ran > held.txt")
        start, card = next_event(gw, sid, start, "approval.request")
        assert (card.get("payload") or {}).get("description") == held_words(bot.name), (
            "the card is the hold's, in the plugin's own words"
        )
        time.sleep(4)  # a call that was going to run would have by now (a container answers in well under a second)
        assert not marker.exists(), "the held call did not run"
        assert not any(e.get("type") == "message.complete" and e.get("session_id") == sid for e in gw.events)
        set_hold(stack, bot, False)
        answer(gw, sid, card, "once")  # the app answers the held card `once` at "I'm done"
        done = finish(gw, sid, start)
    finally:
        gw.close()
    assert (done.get("payload") or {}).get("status") != "error", done
    assert marker.read_text().strip() == "ran", "after the hand back the call ran"


def test_a_card_of_the_policy_is_not_the_hold_s_and_the_person_answers_it_themselves(
    stack: HermesStack, bots: Callable[..., Bot]
) -> None:
    bot = bots("ask", in_project=True)
    gw = connect(stack, bot.name)
    marker = bot.project / "asked.txt"
    try:
        set_hold(stack, bot, True)
        sid, start = start_turn(gw, stack, "echo ran > asked.txt")
        start, card = next_event(gw, sid, start, "approval.request")
        description = (card.get("payload") or {}).get("description")
        assert description != held_words(bot.name) and "paused" not in str(description), (
            "the policy's card is its own: the app does not answer it for the person"
        )
        time.sleep(2)
        assert not marker.exists(), "nothing ran before the person answered"
        answer(gw, sid, card, "once")
        done = finish(gw, sid, start)
    finally:
        gw.close()
        set_hold(stack, bot, False)
    assert (done.get("payload") or {}).get("status") != "error", done
    assert marker.read_text().strip() == "ran"


# The screen (phase 2) ----------------------------------------------------------------------------------------------


def has_display(image: str) -> bool:
    probe = docker("run", "--rm", "--entrypoint", "sh", image, "-c", "command -v Xvnc", check=False, timeout=120)
    return probe.returncode == 0


class Relay:
    """The host's relay as a pipe: bytes the viewer would send go to its stdin, the display's come from its stdout."""

    def __init__(self, cid: str, sock: str) -> None:
        self.proc = subprocess.Popen(
            ["docker", "exec", "-i", "-u", "pn", cid, "python3", "-c", RELAY, sock],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )

    def send(self, data: bytes) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(data)
        self.proc.stdin.flush()

    def read(self, n: int, wait: float = 30) -> bytes:
        assert self.proc.stdout is not None
        fd = self.proc.stdout.fileno()
        end = time.monotonic() + wait
        got = b""
        while len(got) < n:
            left = end - time.monotonic()
            if left <= 0 or not select.select([fd], [], [], left)[0]:
                raise TimeoutError(f"the screen sent {len(got)} of {n} bytes")
            chunk = os.read(fd, n - len(got))
            if not chunk:
                raise EOFError(f"the relay ended after {len(got)} of {n} bytes")
            got += chunk
        return got

    def close(self) -> None:
        self.proc.kill()
        self.proc.wait(timeout=10)


def engine_record(stack: HermesStack, bot: Bot) -> JsonObject:
    """The engine's own record of the bot's screen, read as the host reads it (``source::marker``)."""
    path = stack.home / "profiles" / bot.name / "bot-desktop" / "sandbox.json"
    end = time.monotonic() + 180
    while time.monotonic() < end:
        if path.is_file():
            doc: JsonObject = json.loads(path.read_text())
            assert doc["profile"] == bot.name and re.fullmatch(r"[0-9a-f]{1,128}", doc["container"]), doc
            assert doc["dir"].startswith("/tmp/hermes-bot-desktop/"), doc
            return doc
        time.sleep(1)
    raise TimeoutError(f"the engine wrote no screen record at {path}")


def connect_relay(cid: str, sock: str) -> tuple[Relay, bytes]:
    """The relay, once the display's socket takes a connection (the display needs a few seconds): with the server's
    version banner."""
    end = time.monotonic() + 120
    while True:
        relay = Relay(cid, sock)
        try:
            return relay, relay.read(12, wait=10)
        except (TimeoutError, EOFError):
            relay.close()
            if time.monotonic() > end:
                raise
            time.sleep(2)


def read_update(relay: Relay, width: int, height: int, bytes_per_pixel: int, covered: bytearray) -> None:
    """One FramebufferUpdate, every rectangle read whole off the wire (so the stream stays in step): each is raw, lies
    inside the screen and has its pixel bytes; the pixels it covers are marked in ``covered``."""
    kind, _, rects = struct.unpack(">BBH", relay.read(4))
    assert kind == 0 and rects >= 1, "a FramebufferUpdate with rectangles"
    for _ in range(rects):
        x, y, w, h, encoding = struct.unpack(">HHHHi", relay.read(12))
        assert encoding == 0, f"raw encoding, the only one asked for: {encoding}"
        assert w > 0 and h > 0 and x + w <= width and y + h <= height, f"inside the screen: {(x, y, w, h)}"
        pixels = relay.read(w * h * bytes_per_pixel, wait=60)
        assert len(pixels) == w * h * bytes_per_pixel
        for row in range(y, y + h):
            covered[row * width + x : row * width + x + w] = b"\x01" * w


def test_the_screen_answers_the_hosts_relay_with_rfb_3_8_and_a_picture(
    stack: HermesStack, bots: Callable[..., Bot]
) -> None:
    if not has_display(IMAGE):
        pytest.skip(f"{IMAGE} has no display (no Xvnc): the screen is tested on the desktop sandbox image only")
    bot = bots("allow")
    gw = connect(stack, bot.name)
    try:
        sid, start = start_turn(gw, stack, "true")  # the engine makes the bot's container on its first tool call
        finish(gw, sid, start)
        started = gw.result("display.start", {"profile": bot.name}, timeout=180)
        assert started is not None
    finally:
        gw.close()
    record = engine_record(stack, bot)
    ids = bot.containers("--filter", "status=running")
    assert len(ids) == 1 and ids[0].startswith(record["container"]), (ids, record)
    relay, banner = connect_relay(ids[0], f"{record['dir']}/rfb.sock")
    try:
        assert banner == b"RFB 003.008\n", f"the host's gate accepts only RFB 3.8: {banner!r}"
        relay.send(b"RFB 003.008\n")
        kinds = relay.read(1)[0]
        types = list(relay.read(kinds))
        assert 1 in types, f"the display offers no-auth (the 0600 socket is its guard): {types}"
        relay.send(bytes([1]))
        assert struct.unpack(">I", relay.read(4))[0] == 0, "security result: ok"
        relay.send(bytes([1]))  # ClientInit, shared
        width, height = struct.unpack(">HH", relay.read(4))
        pixel_format = relay.read(16)
        bytes_per_pixel = pixel_format[0] // 8
        name = relay.read(struct.unpack(">I", relay.read(4))[0])
        assert width > 0 and height > 0 and name and bytes_per_pixel > 0
        relay.send(struct.pack(">BxHi", 2, 1, 0))  # SetEncodings: Raw
        covered = bytearray(width * height)
        for _ in range(MAX_UPDATES):  # Xvnc cuts an update into strips, and may not send the whole screen at once
            relay.send(struct.pack(">BBHHHH", 3, 0, 0, 0, width, height))  # FramebufferUpdateRequest, whole screen
            read_update(relay, width, height, bytes_per_pixel, covered)
            if all(covered):
                break
        assert all(covered), "the framebuffer updates together cover the whole screen"
    finally:
        relay.close()
