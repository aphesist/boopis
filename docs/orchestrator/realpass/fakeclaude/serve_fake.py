"""the repository's fake model server for the pass: python3 -I serve_fake.py <port> <tests/e2e dir>; every model answers with
the onboarding and interview scripts (tests/e2e/fake_model_server.py), Try it's reading (the feedforward e2e test's shape, for the
setup's draft), the first-run replay (`house_replay_onboarding` when asked to show the tour again) and a plain reply to a chat."""
import json, sys, threading
sys.path.insert(0, sys.argv[2])
from fake_model_server import INTERVIEW_SCRIPT, ONBOARDING_SCRIPT, FakeModelServer  # noqa: E402

def mark(i, text, kind, reading, question, opts, guess, conf):
    return {"id": f"m{i}", "text": text, "occurrence": 1, "kind": kind, "reading": reading, "question": question,
            "options": [{"value": v, "label": l, "desc": d} for v, l, d in opts], "guess": guess, "confidence": conf, "free": True}

READING = {
    "marks": [
        mark(1, "the billing helpers", "ambiguous", "the helpers in billing/", "Which helpers?",
             [("billing", "the helpers in billing/", "the module's own"), ("all", "every billing helper", "across the codebase")], "billing", 0.7),
        mark(2, "ship it", "ambiguous", "open a pull request", "What does ship it mean here?",
             [("pr", "open a pull request", "You review it"), ("push", "push to main", "No review")], "pr", 0.6),
    ],
    "assumptions": [{"id": "a1", "text": "the helpers in billing/"}],
    "level": {"value": 1, "why": "a refactor across one module"},
}
script = {**ONBOARDING_SCRIPT, **INTERVIEW_SCRIPT,
          "<draft id=": ("reply " + json.dumps(READING),),
          "tour again": ("call house_replay_onboarding {}", "reply Showing you around again."),
          "hello boopis": ("reply Hello. Your team is ready; tell me what to hand them.",),
          "first question for boopis": ("reply First answer from boopis.",),
          "second question for boopis": ("reply Second answer from boopis.",),
          "third question, take your time": ("reply Third answer from boopis.",),
          "a question for kai": ("reply An answer from kai.",),
          "continue question for boopis": ("reply Continued answer from boopis.",),
          "last question for boopis": ("reply Last answer from boopis.",)}
models = ("fake", "opus", "sonnet", "haiku", "claude-opus-5-5")
with FakeModelServer(int(sys.argv[1]), models, dict.fromkeys(models, script)) as fake:
    print("fake model on", fake.url, flush=True)
    threading.Event().wait()
