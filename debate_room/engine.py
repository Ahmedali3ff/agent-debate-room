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
    structured: bool = True

    def to_dict(self) -> dict:
        d = asdict(self)
        d.pop("structured")
        return d


CONTEXT_TURNS = 4  # personas only see the latest turns, so small models keep their context short
MAX_TRANSCRIPT_CHARS = 6000


def _transcript(turns: list[Turn], last: int | None = None) -> str:
    chosen = turns[-last:] if last else turns
    text = "\n".join(f"[{t.speaker}] {t.text}" for t in chosen)
    return text[-MAX_TRANSCRIPT_CHARS:]


def _clean_turn(text: str, speaker: str) -> str:
    """Small models often prefix their own name or ramble; keep a short, clean answer."""
    t = re.sub(rf"^\s*\[?{re.escape(speaker)}\]?\s*[:\-]\s*", "", text.strip(), flags=re.I)
    return t.strip().strip('"') or "(no answer)"


def repair_json(text: str):
    """Best effort parse of the JSON object in a small model's reply. Returns a dict or None."""
    t = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", t, re.S)
    if fence:
        t = fence.group(1).strip()
    start = t.find("{")
    if start < 0:
        return None
    end = t.rfind("}")
    body = t[start : end + 1] if end > start else t[start:]  # a cut-off reply has no closing brace
    attempts = [body]
    fixed = body.replace("\u201c", '"').replace("\u201d", '"').replace("\u2019", "'")
    fixed = re.sub(r",\s*([}\]])", r"\1", fixed)  # trailing commas
    attempts.append(fixed)
    attempts.append(re.sub(r"(?<![\w\\])'([^'\n]*?)'(?=\s*[:,}\]])", r'"\1"', fixed))  # single quotes
    # close anything left open (truncated output)
    closed = fixed
    if end <= start or closed.count("{") > closed.count("}"):
        closed = re.sub(r",\s*$", "", closed.rstrip())
        if closed.count('"') % 2:
            closed += '"'
        closed += "]" * max(0, closed.count("[") - closed.count("]")) + "}" * max(0, closed.count("{") - closed.count("}"))
    attempts.append(closed)
    for candidate in attempts:
        try:
            data = json.loads(candidate)
            if isinstance(data, dict):
                return data
        except json.JSONDecodeError:
            continue
    return None


def parse_recommendation(raw: str) -> Recommendation:
    """Parse the moderator's JSON, repairing common small-model mistakes.

    Falls back to plain text if the model ignored the format."""
    data = repair_json(raw)
    if data is not None:
        try:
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
        except (AttributeError, TypeError):
            pass
    return Recommendation(recommendation=raw.strip(), structured=False)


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
            prompt = f"DECISION: {decision}\n\nDebate so far:\n{_transcript(turns, CONTEXT_TURNS) or '(nobody has spoken yet)'}\n\nYour turn (round {r} of {rounds})."
            turn = Turn(r, persona.name, _clean_turn(provider.complete(persona.system, prompt), persona.name))
            turns.append(turn)
            yield turn
    prompt = f"DECISION: {decision}\n\nFull debate:\n{_transcript(turns)}"
    rec = parse_recommendation(provider.complete(MODERATOR_SYSTEM, prompt, json_mode=True))
    if not rec.structured:  # one retry with a stricter nudge before giving up on structure
        retry = prompt + "\n\nReply with ONLY the JSON object. No other text."
        again = parse_recommendation(provider.complete(MODERATOR_SYSTEM, retry, json_mode=True))
        if again.structured:
            rec = again
    yield rec
