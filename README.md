<p align="center">
  <img src="docs/banner.svg" alt="Agent Debate Room" width="100%"/>
</p>

# agent-debate-room
Agent Debate Room: agents with different personas (optimist, skeptic, financial analyst) debate your decision and a moderator produces a structured recommendation. CLI + streaming web UI.

## Quick start

Needs Python 3.9+ and no extra packages.

```bash
# runs offline with a built-in mock provider, no API key
python -m debate_room "Should I quit my job to start a company?"
python -m debate_room "Should I buy a car?" --rounds 3 --json
python -m debate_room --serve            # streaming web UI on http://127.0.0.1:8000
```

Each round, the Optimist, the Skeptic and the Financial Analyst speak in turn and respond to each other. Then the Moderator writes a structured recommendation: recommendation, summary, pros, cons, risks, next steps and a confidence level.

## Use a real model

Configure with environment variables (see `.env.example`):

| Variable | Meaning |
| --- | --- |
| `DEBATE_PROVIDER` | `mock` (default), `anthropic` or `openai` |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | key for the chosen provider |
| `DEBATE_MODEL` | model name (defaults: `claude-sonnet-4-5`, `gpt-4o-mini`) |
| `DEBATE_BASE_URL` | override for OpenAI-compatible servers |
| `DEBATE_ROUNDS` | debate rounds (default 2) |

```bash
DEBATE_PROVIDER=anthropic ANTHROPIC_API_KEY=... python -m debate_room "Should I rent or buy?"
```

## Tests

```bash
pip install pytest && pytest
```
