"""Command line interface: python -m debate_room "Should I ...?" """

from __future__ import annotations

import argparse
import json
import sys

from .config import Config
from .engine import Recommendation, Turn, run_debate
from .providers import ProviderError, make_provider


def format_recommendation(rec: Recommendation) -> str:
    lines = ["", "=== Moderator's recommendation ===", rec.recommendation, ""]
    if rec.summary:
        lines += [rec.summary, ""]
    for title, items in (("Pros", rec.pros), ("Cons", rec.cons), ("Risks", rec.risks), ("Next steps", rec.next_steps)):
        if items:
            lines.append(f"{title}:")
            lines += [f"  - {i}" for i in items]
    lines.append(f"Confidence: {rec.confidence}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="debate_room", description="Let an optimist, a skeptic and a financial analyst debate your decision.")
    ap.add_argument("decision", nargs="?", help="The decision to debate, e.g. 'Should I buy a car?'")
    ap.add_argument("--rounds", type=int, help="Debate rounds (default: DEBATE_ROUNDS or 2)")
    ap.add_argument("--json", action="store_true", help="Print the final recommendation as JSON")
    ap.add_argument("--serve", action="store_true", help="Start the streaming web UI instead")
    ap.add_argument("--port", type=int, default=8000, help="Port for --serve (default 8000)")
    args = ap.parse_args(argv)

    cfg = Config.from_env()
    if args.rounds:
        cfg = Config(**{**cfg.__dict__, "rounds": max(1, args.rounds)})
    if args.serve:
        from .web import serve

        serve(cfg, args.port)
        return 0
    if not args.decision:
        ap.error("give a decision to debate, or use --serve")
    try:
        provider = make_provider(cfg)
        rec = None
        for item in run_debate(provider, args.decision, cfg.rounds):
            if isinstance(item, Turn):
                if not args.json:
                    print(f"\n[Round {item.round}] {item.speaker}:\n{item.text}", flush=True)
            else:
                rec = item
    except (ProviderError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(rec.to_dict(), indent=2))
    else:
        print(format_recommendation(rec))
    return 0


if __name__ == "__main__":
    sys.exit(main())
