"""A fake OpenAI-compatible model server (stdlib only) for end-to-end tests.

    GET  /v1/models
    POST /v1/chat/completions      stream=true answers as SSE, stream=false as JSON

The reply is scripted by the LAST USER MESSAGE of the request, so a test prompt carries its own
script. Directives, in order of appearance:

    @@call <tool_name> <json-args>@@    emit a tool call
    @@reply <text>@@                    final text reply
    @@usage <json>@@                    the ``usage`` object of every reply to this prompt
    @@fail <code>@@                     answer every request for this prompt with HTTP <code> (a provider that is down)

The n-th ``call``/``reply`` fires when the conversation holds n tool results after the last user
message. When the directives run out the server answers ``DONE <model> | last tool result: ...``.
A prompt with no directive gets ``FAKE-REPLY from <model>``. Requests Hermes makes on its own
(titles, probes) carry no directive and get a plain reply.

A server built with ``scripts={model_id: ["call <tool> <json>", "reply <text>", ...]}`` answers a request to
that model by its script when the last user message carries no directive of its own. That is how a
delegated child (whose first message is written by the plugin, not by the test) is made to behave: each
model id has a fixed behaviour, whichever endpoint serves it. A model's script may instead be a mapping
``{substring: [lines]}``: the first non-empty substring found in the last user message picks its lines, and
the key ``""`` is the default.

Every request is recorded in ``FakeModelServer.requests``. Nothing here is a product code path: it
is a test double and lives only under ``tests/``.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import re
import threading
import time
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, ClassVar

DIRECTIVE = re.compile(r"@@(call|reply|usage)\s+(.*?)@@", re.DOTALL)
FAIL = re.compile(r"@@fail\s+(\d{3})@@")
DEFAULT_USAGE: dict[str, Any] = {
    "prompt_tokens": 100,
    "completion_tokens": 10,
    "total_tokens": 110,
}

JsonObject = dict[str, Any]


@dataclass(frozen=True)
class RecordedRequest:
    method: str
    path: str
    body: JsonObject
    authorization: str = ""  # the Authorization header, so a test can prove which key reached the model

    @property
    def model(self) -> str:
        return str(self.body.get("model", ""))

    @property
    def tool_names(self) -> list[str]:
        out: list[str] = []
        for tool in self.body.get("tools") or []:
            fn = tool.get("function") or {}
            out.append(str(fn.get("name") or tool.get("name")))
        return out

    @property
    def messages(self) -> list[JsonObject]:
        return list(self.body.get("messages") or [])


def text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(
            str(p.get("text", "")) for p in content if isinstance(p, dict) and p.get("type") in ("text", "input_text")
        )
    return ""


@dataclass(frozen=True)
class Plan:
    """What the server answers: a text, or one tool call, with the usage to report."""

    text: str | None
    tool: tuple[str, JsonObject] | None
    usage: JsonObject


Script = Sequence[str] | Mapping[str, Sequence[str]]


def script_lines(script: Script, user_text: str) -> Sequence[str]:
    """The directive lines a model's script gives for a request whose last user message is ``user_text``."""
    if isinstance(script, Mapping):
        return next(
            (lines for key, lines in script.items() if key and key in user_text),
            script.get("", ()),
        )
    return script


def failure_of(body: JsonObject) -> int:
    """The HTTP status a ``@@fail <code>@@`` prompt asks for, 0 for none."""
    msgs: list[JsonObject] = list(body.get("messages") or [])
    user = next((text_of(m.get("content")) for m in reversed(msgs) if m.get("role") == "user"), "")
    found = FAIL.search(user)
    return int(found.group(1)) if found else 0


def plan_reply(body: JsonObject, scripts: Mapping[str, Script] | None = None) -> Plan:
    msgs: list[JsonObject] = list(body.get("messages") or [])
    model = str(body.get("model", "?"))
    idx = next((i for i in range(len(msgs) - 1, -1, -1) if msgs[i].get("role") == "user"), -1)
    if idx < 0:
        return Plan(f"FAKE-REPLY from {model}", None, DEFAULT_USAGE)
    user_text = text_of(msgs[idx].get("content"))
    found = DIRECTIVE.findall(user_text)
    usage = dict(DEFAULT_USAGE)
    steps: list[tuple[str, str]] = []
    for kind, rest in found:
        if kind == "usage":
            usage = json.loads(rest)
        else:
            steps.append((kind, rest.strip()))
    if not steps and scripts and model in scripts:
        for line in script_lines(scripts[model], user_text):
            kind, _, rest = line.partition(" ")
            steps.append((kind, rest.strip()))
    results = [m for m in msgs[idx + 1 :] if m.get("role") == "tool"]
    if not steps:
        return Plan(f"FAKE-REPLY from {model}", None, usage)
    if len(results) >= len(steps):
        snippet = text_of(results[-1].get("content"))[:400] if results else ""
        return Plan(f"DONE {model} | last tool result: {snippet}", None, usage)
    kind, rest = steps[len(results)]
    if kind == "reply":
        return Plan(rest, None, usage)
    name, _, args = rest.partition(" ")
    return Plan(None, (name, json.loads(args) if args.strip() else {}), usage)


#: The main bot's starter team, as a model would propose it (ADR-0066): a message that asks for a "starter team"
#: calls ``house_propose_team`` with a small team for the job the message names, then says so. ``serve_stack.py``
#: serves it for the stack's models, so the desktop smoke's ``onboarding_propose`` gets a plan through the real host;
#: the plugin's end-to-end test gives it to its own server. Neutral names only.
ONBOARDING_FRAGMENT = (
    'version: 1\nbots:\n  kai:\n    role: Writes and reviews code\n    look: {shape: circle, color: "#4fc9a8"}\n'
)
ONBOARDING_LINES: tuple[str, ...] = (
    "call house_propose_team "
    + json.dumps({"fragment": ONBOARDING_FRAGMENT, "reason": "A starter team for code", "job_id": "onboarding"}),
    "reply Here is a small team. Hold the button to build it.",
)
ONBOARDING_SCRIPT: dict[str, tuple[str, ...]] = {"starter team": ONBOARDING_LINES}


#: A new bot's interview (``plugins/boopis/bots/interview.py``): the plugin's side calls carry their instructions in the
#: last user message, so each is picked by a phrase of them, and answered as the strict JSON the plugin checks. Then the
#: bot's first turn answers the person's answers. Data only, neutral words; ``serve_stack.py`` serves it with the
#: onboarding script for the stack's models.
INTERVIEW_NEXT = {
    "ack": "Great, research it is.",
    "ask": "Which topics should I research?",
    "choices": ["Work topics", "News and trends", "Papers"],
}
INTERVIEW_STYLE = {
    "ack": "Work topics, got it.",
    "ask": "What tone should your summaries have?",
    "choices": ["Plain and short", "Detailed", "Friendly"],
}
INTERVIEW_PROFILE = {
    "description": "Researches work topics and sums them up",
    "instructions": "You research work topics for one person and sum them up in plain notes.\nKeep replies short.",
}
INTERVIEW_READY = "Ready. I will dig into work topics and sum them up. What should I look into first?"
INTERVIEW_SCRIPT: dict[str, tuple[str, ...]] = {
    "boopis_interview_profile": ("reply " + json.dumps(INTERVIEW_PROFILE),),
    "narrows down the work": ("reply " + json.dumps(INTERVIEW_NEXT),),
    "either the tone": ("reply " + json.dumps(INTERVIEW_STYLE),),
    "Research and summaries. Work topics.": ("reply " + INTERVIEW_READY,),
}


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server: FakeModelServer  # type: ignore[assignment]

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, code: int, obj: Any) -> None:
        raw = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        self.server.record(RecordedRequest("GET", self.path, {}, self.headers.get("Authorization", "")))
        if self.path.rstrip("/") in ("/v1/models", "/models"):
            data = [
                {
                    "id": m,
                    "object": "model",
                    "created": 0,
                    "owned_by": "fake",
                    "context_length": 200000,
                }
                for m in self.server.models
            ]
            self._send_json(200, {"object": "list", "data": data})
        else:  # Hermes probes /api/tags, /props, /version ...: 404 is the answer
            self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try:
            body: JsonObject = json.loads(raw or b"{}")
        except ValueError:
            body = {"_raw": raw.decode("utf-8", "replace")}
        self.server.record(RecordedRequest("POST", self.path, body, self.headers.get("Authorization", "")))
        if not self.path.rstrip("/").endswith("/chat/completions"):
            self._send_json(404, {"error": "unsupported path " + self.path})
            return
        failing = failure_of(body)
        if failing:
            self._send_json(failing, {"error": {"message": "fake failure", "type": "server_error"}})
            return
        plan = plan_reply(body, self.server.scripts)
        model = str(body.get("model", "fake"))
        cid, created = "chatcmpl-" + uuid.uuid4().hex[:12], int(time.time())
        if body.get("stream"):
            self._stream(plan, model, cid, created)
        else:
            self._send_json(200, self._complete(plan, model, cid, created))

    @staticmethod
    def _message(plan: Plan) -> tuple[JsonObject, str]:
        if plan.tool is None:
            return {"role": "assistant", "content": plan.text}, "stop"
        name, args = plan.tool
        call = {
            "id": "call_" + uuid.uuid4().hex[:10],
            "type": "function",
            "function": {"name": name, "arguments": json.dumps(args)},
        }
        return {
            "role": "assistant",
            "content": None,
            "tool_calls": [call],
        }, "tool_calls"

    def _complete(self, plan: Plan, model: str, cid: str, created: int) -> JsonObject:
        msg, finish = self._message(plan)
        return {
            "id": cid,
            "object": "chat.completion",
            "created": created,
            "model": model,
            "usage": plan.usage,
            "choices": [{"index": 0, "message": msg, "finish_reason": finish}],
        }

    def _stream(self, plan: Plan, model: str, cid: str, created: int) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()

        def send(
            delta: JsonObject | None,
            finish: str | None = None,
            usage: JsonObject | None = None,
        ) -> None:
            chunk: JsonObject = {
                "id": cid,
                "object": "chat.completion.chunk",
                "created": created,
                "model": model,
                "choices": [] if delta is None else [{"index": 0, "delta": delta, "finish_reason": finish}],
            }
            if usage is not None:
                chunk["usage"] = usage
            self.wfile.write(b"data: " + json.dumps(chunk).encode() + b"\n\n")
            self.wfile.flush()

        send({"role": "assistant", "content": ""})
        msg, finish = self._message(plan)
        if plan.tool is None:
            text = plan.text or ""
            for i in range(0, len(text), 12):
                send({"content": text[i : i + 12]})
        else:
            call = msg["tool_calls"][0]
            send(
                {
                    "tool_calls": [
                        {
                            "index": 0,
                            "id": call["id"],
                            "type": "function",
                            "function": {
                                "name": call["function"]["name"],
                                "arguments": "",
                            },
                        }
                    ]
                }
            )
            args = call["function"]["arguments"]
            for i in range(0, len(args), 16):
                send({"tool_calls": [{"index": 0, "function": {"arguments": args[i : i + 16]}}]})
        send({}, finish)
        send(None, usage=plan.usage)  # the usage chunk (stream_options.include_usage)
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()


class FakeModelServer(ThreadingHTTPServer):
    """``with FakeModelServer() as fake:`` serves on 127.0.0.1 in a thread; ``fake.url`` is the base."""

    daemon_threads = True
    default_models: ClassVar[tuple[str, ...]] = ("claude-opus-5-5", "claude-fable-5-2")

    def __init__(
        self,
        port: int = 0,
        models: tuple[str, ...] | None = None,
        scripts: Mapping[str, Script] | None = None,
    ) -> None:
        super().__init__(("127.0.0.1", port), _Handler)
        self.models = models or self.default_models
        self.scripts: Mapping[str, Script] = scripts or {}
        self.requests: list[RecordedRequest] = []
        self._lock = threading.Lock()
        self._thread = threading.Thread(target=self.serve_forever, daemon=True)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}/v1"

    def record(self, request: RecordedRequest) -> None:
        with self._lock:
            self.requests.append(request)

    def chat_requests(self) -> list[RecordedRequest]:
        with self._lock:
            return [r for r in self.requests if r.method == "POST" and r.path.rstrip("/").endswith("/chat/completions")]

    def __enter__(self) -> FakeModelServer:
        self._thread.start()
        return self

    def __exit__(self, *_exc: object) -> None:
        self.shutdown()
        self.server_close()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--port", type=int, default=18080)
    ap.add_argument("--models", default=",".join(FakeModelServer.default_models))
    args = ap.parse_args()
    with FakeModelServer(args.port, tuple(args.models.split(","))) as fake:
        print(f"fake model on {fake.url}", flush=True)
        with contextlib.suppress(KeyboardInterrupt):
            threading.Event().wait()


if __name__ == "__main__":
    main()
