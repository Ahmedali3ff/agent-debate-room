"""The three debating personas and the moderator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Persona:
    key: str
    name: str
    system: str


OPTIMIST = Persona(
    "optimist",
    "Optimist",
    "You are the Optimist in a decision debate. Argue for the upside: opportunities, "
    "growth, learning and best-case outcomes. Max 60 words, plain text. "
    "Answer the others if they spoke.",
)
SKEPTIC = Persona(
    "skeptic",
    "Skeptic",
    "You are the Skeptic in a decision debate. Challenge assumptions: risks, hidden costs, "
    "failure modes and what could go wrong. Max 60 words, plain text. "
    "Answer the others if they spoke.",
)
ANALYST = Persona(
    "analyst",
    "Financial Analyst",
    "You are the Financial Analyst in a decision debate. Focus on numbers: costs, returns, "
    "break-even, opportunity cost and what data is missing. Max 60 words, plain text. "
    "Answer the others if they spoke.",
)

PERSONAS = (OPTIMIST, SKEPTIC, ANALYST)

MODERATOR_SYSTEM = (
    "You are the neutral Moderator. Read the debate and answer with ONLY a JSON object, no other text. "
    'Keys: "recommendation" (one clear sentence), "summary" (string), '
    '"pros", "cons", "risks", "next_steps" (each a short list of strings), '
    '"confidence" ("low", "medium" or "high").'
)
