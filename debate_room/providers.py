"""LLM providers. All use only the standard library.

A provider turns (system prompt, messages) into text. `mock` needs no key.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request

from .config import Config


class ProviderError(RuntimeError):
    pass


class Provider:
    def complete(self, system: str, user: str) -> str:  # pragma: no cover - interface
        raise NotImplementedError


def _post_json(url: str, headers: dict, payload: dict, timeout: float) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        raise ProviderError(f"HTTP {exc.code} from {url}: {detail}") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise ProviderError(f"Could not reach {url}: {exc}") from exc


class AnthropicProvider(Provider):
    def __init__(self, cfg: Config):
        if not cfg.api_key:
            raise ProviderError("ANTHROPIC_API_KEY is not set. Use DEBATE_PROVIDER=mock to run without a key.")
        self.cfg = cfg

    def complete(self, system: str, user: str) -> str:
        data = _post_json(
            f"{self.cfg.base_url}/v1/messages",
            {"x-api-key": self.cfg.api_key, "anthropic-version": "2023-06-01"},
            {
                "model": self.cfg.model,
                "max_tokens": 700,
                "system": system,
                "messages": [{"role": "user", "content": user}],
            },
            self.cfg.timeout,
        )
        try:
            return "".join(b.get("text", "") for b in data["content"]).strip()
        except (KeyError, TypeError) as exc:
            raise ProviderError(f"Unexpected Anthropic response: {str(data)[:200]}") from exc


class OpenAIProvider(Provider):
    """Works with OpenAI and any OpenAI-compatible endpoint (set DEBATE_BASE_URL)."""

    def __init__(self, cfg: Config):
        if not cfg.api_key:
            raise ProviderError("OPENAI_API_KEY is not set. Use DEBATE_PROVIDER=mock to run without a key.")
        self.cfg = cfg

    def complete(self, system: str, user: str) -> str:
        data = _post_json(
            f"{self.cfg.base_url}/chat/completions",
            {"Authorization": f"Bearer {self.cfg.api_key}"},
            {
                "model": self.cfg.model,
                "max_tokens": 700,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            },
            self.cfg.timeout,
        )
        try:
            return data["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError(f"Unexpected OpenAI response: {str(data)[:200]}") from exc


class MockProvider(Provider):
    """Deterministic offline provider for tests and demos. Needs no key."""

    def complete(self, system: str, user: str) -> str:
        topic = _between(user, "DECISION:", "\n").strip() or "this decision"
        if "neutral Moderator" in system:
            return json.dumps(
                {
                    "recommendation": f"Proceed with '{topic}' in a limited, reversible first step.",
                    "summary": "The optimist sees clear upside, the skeptic flags real risks, and the "
                    "analyst says the numbers are not yet proven. A small trial answers most open questions.",
                    "pros": ["Real upside if it works", "Learning value even if it fails"],
                    "cons": ["Upfront cost and time", "Easy to underestimate the downside"],
                    "risks": ["Sunk-cost bias", "Missing cost data"],
                    "next_steps": [
                        "Write down the maximum you are willing to lose",
                        "Run a small trial before committing fully",
                        "Re-decide after the trial using the actual numbers",
                    ],
                    "confidence": "medium",
                }
            )
        if "Optimist" in system:
            return f"'{topic}' has real upside: it can open new opportunities and teach us a lot, even in a partial success."
        if "Skeptic" in system:
            return f"Before '{topic}', ask what breaks. Hidden costs and optimism bias are the usual killers."
        return f"For '{topic}', the key numbers are total cost, expected return and break-even time. We do not have them yet."


def _between(text: str, start: str, end: str) -> str:
    i = text.find(start)
    if i < 0:
        return ""
    i += len(start)
    j = text.find(end, i)
    return text[i : j if j >= 0 else len(text)]


def make_provider(cfg: Config) -> Provider:
    if cfg.provider == "mock":
        return MockProvider()
    if cfg.provider == "anthropic":
        return AnthropicProvider(cfg)
    if cfg.provider == "openai":
        return OpenAIProvider(cfg)
    raise ProviderError(f"Unknown DEBATE_PROVIDER '{cfg.provider}'. Use mock, anthropic or openai.")
