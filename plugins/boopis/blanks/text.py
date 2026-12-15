"""The words a blank puts in front of the model: the lapse note and the correction (spec sections 3.3 and 5.2).
Every client sends a correction with the same bytes, so the text is made here and only here."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

CORRECTION_HEADER = "[Correction to your guess]"
CORRECTION_FOOTER = (
    "This corrects an assumption; it is not a new task. Change only what depended on it, say in one line what you "
    "changed, and stop."
)
BOT_REFUSAL = "Bots ask through approvals, not questions."
WORKER_REFUSAL = "A worker cannot ask the owner. Make the best choice you can, say so in your report, and go on."
LINE_MAX = 300


def lapse_note(guess: str) -> str:
    return (
        f"The owner has not answered yet. Go on with your guess ({guess}) and mention it once in your reply as an "
        "assumption. Do not ask this question again in your reply: it stays open for them as a card. If they answer "
        f"later, you will get a message that starts with {CORRECTION_HEADER}."
    )


def one_line(value: str) -> str:
    """Newlines become spaces, and a value longer than 300 characters is cut with an ellipsis."""
    flat = " ".join(value.split())
    return flat if len(flat) <= LINE_MAX else flat[: LINE_MAX - 1] + "…"


@dataclass(frozen=True, slots=True)
class LateAnswer:
    question: str
    guess: str
    answer: str


def correction(answers: Sequence[LateAnswer]) -> str:
    """One message for one or more late answers, in the order the questions were asked."""
    lines = [CORRECTION_HEADER]
    for item in answers:
        lines.append(f'Earlier you asked: "{one_line(item.question)}"')
        lines.append(f"You went on with: {one_line(item.guess)}")
        lines.append(f"The owner's answer: {one_line(item.answer)}")
    lines.append(CORRECTION_FOOTER)
    return "\n".join(lines)


def same_answer(a: str, b: str) -> bool:
    """Whether two answers say the same: case, outer spaces and inner runs of spaces are ignored."""
    return " ".join(a.split()).casefold() == " ".join(b.split()).casefold()
