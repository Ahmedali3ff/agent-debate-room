"""The debate loop and the moderator's structured recommendation."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field, asdict
from typing import Iterator

from .personas import MODERATOR_SYSTEM, PERSONAS, Persona
from .providers import Provider

CONFIDENCE = ("low", "medium", "high")


@dataclass
class Turn:
    round: int
    speaker: str
    text: str


@dataclass
class Recommendation:
    recommendation: str
    summary: str = ""
    pros: list = field(default_factory=list)
    cons: list = field(default_factory=list)
    risks: list = field(default_factory=list)
    next_steps: list = field(default_factory=list)
    confidence: str = "medium"

    def to_dict(self) -> dict:
        return asdict(self)


def _transcript(turns: list[Turn]) -> str:
    return "\n".join(f"[{t.speaker}] {t.text}" for t in turns)


def parse_recommendation(raw: str) -> Recommendation:
    """Parse the moderator's JSON. Falls back to plain text if the model ignored the format."""
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    start, end = text.find("{"), text.rfind("}")
    if start >= 0 and end > start:
        try:
            data = json.loads(text[start : end + 1])
            conf = str(data.get("confidence", "medium")).lower()
            return Recommendation(
                recommendation=str(data.get("recommendation", "")).strip() or raw.strip(),
                summary=str(data.get("summary", "")),
                pros=[str(x) for x in data.get("pros", [])],
                cons=[str(x) for x in data.get("cons", [])],
                risks=[str(x) for x in data.get("risks", [])],
                next_steps=[str(x) for x in data.get("next_steps", [])],
                confidence=conf if conf in CONFIDENCE else "medium",
            )
        except (json.JSONDecodeError, AttributeError, TypeError):
            pass
    return Recommendation(recommendation=raw.strip())


def run_debate(
    provider: Provider,
    decision: str,
    rounds: int = 2,
    personas: tuple[Persona, ...] = PERSONAS,
) -> Iterator[Turn | Recommendation]:
    """Yield each Turn as it is produced, then the final Recommendation."""
    decision = decision.strip()
    if not decision:
        raise ValueError("The decision must not be empty.")
    turns: list[Turn] = []
    for r in range(1, rounds + 1):
        for persona in personas:
            prompt = f"DECISION: {decision}\n\nDebate so far:\n{_transcript(turns) or '(nobody has spoken yet)'}\n\nYour turn (round {r} of {rounds})."
            turn = Turn(r, persona.name, provider.complete(persona.system, prompt).strip())
            turns.append(turn)
            yield turn
    prompt = f"DECISION: {decision}\n\nFull debate:\n{_transcript(turns)}"
    yield parse_recommendation(provider.complete(MODERATOR_SYSTEM, prompt))
