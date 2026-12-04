<p align="center">
  <img src="docs/banner.svg" alt="Agent Debate Room" width="100%"/>
</p>

# agent-debate-room
Agent Debate Room: agents with different personas (optimist, skeptic, financial analyst) debate your decision and a moderator produces a structured recommendation. CLI + streaming web UI.

## Quick start (free, offline, no account)

By default the debate runs on a small open model on your own computer through [Ollama](https://ollama.com). Nothing is sent anywhere and nothing is paid for. Needs Python 3.9+ and no Python packages.

### Windows setup

1. Install Ollama: download the installer from https://ollama.com/download and run it. It starts in the background (tray icon).
2. Open PowerShell and download a small model once (about 2 GB):
   ```powershell
   ollama pull llama3.2
   ```
   Alternative for weaker PCs: `ollama pull qwen2.5:1.5b`. For better answers on a stronger PC: `ollama pull qwen2.5:7b`.
3. Run a debate from this folder:
   ```powershell
   python -m debate_room "Should I quit my job to start a company?"
   ```
   To use another model: `$env:DEBATE_MODEL = "qwen2.5:1.5b"` first (in cmd: `set DEBATE_MODEL=qwen2.5:1.5b`).
4. Or open the streaming web UI: `python -m debate_room --serve`, then go to http://127.0.0.1:8000.

macOS / Linux: install Ollama from the same site, then the same `ollama pull` and `python -m debate_room ...` commands.

If you see "Cannot reach Ollama", start the Ollama app. If you see "does not have the model", run the `ollama pull` it prints.

### Hardware (honest estimate, not benchmarked here)

| Setup | What to expect |
| --- | --- |
| 4 GB RAM, any CPU | `qwen2.5:1.5b` only. Works, answers are weak. |
| 8 GB RAM, no GPU (minimum I would advise) | `llama3.2` (3B). Usable. A 2-round debate is about 7 model calls, roughly 1 to 3 minutes on a laptop CPU. |
| 16 GB RAM, or a GPU with 6+ GB VRAM | `qwen2.5:7b` or `llama3.1:8b`. Clearly better debates, a few times faster with a GPU. |

Small models sometimes ignore the JSON format. The moderator step repairs common mistakes and retries once, and falls back to plain text if it still fails.

### Other ways to run it

```bash
python -m debate_room "Should I buy a car?" --rounds 3 --json
DEBATE_PROVIDER=mock python -m debate_room "Should I buy a car?"   # canned answers, instant, for demos and tests
```

Each round, the Optimist, the Skeptic and the Financial Analyst speak in turn and respond to each other. Then the Moderator writes a structured recommendation: recommendation, summary, pros, cons, risks, next steps and a confidence level.

## Configuration

Environment variables (see `.env.example`):

| Variable | Meaning |
| --- | --- |
| `DEBATE_PROVIDER` | `ollama` (default), `local`, `mock`, and the optional paid `anthropic` / `openai` |
| `DEBATE_MODEL` | model name (default `llama3.2` for Ollama) |
| `DEBATE_BASE_URL` | server URL (default `http://localhost:11434` for Ollama) |
| `DEBATE_ROUNDS` | debate rounds (default 2) |
| `DEBATE_TIMEOUT` | seconds to wait per model call (default 180 locally, 60 for paid APIs) |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | only for the optional paid providers |

`DEBATE_PROVIDER=local` talks to any OpenAI-compatible local server (llama.cpp `llama-server`, LM Studio, vLLM). Default URL `http://localhost:8080/v1`, no key needed.

## Tests

```bash
pip install pytest && pytest
```
