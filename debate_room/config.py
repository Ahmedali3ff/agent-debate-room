"""Configuration read from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    provider: str = "ollama"  # mock | ollama | local | anthropic | openai
    api_key: str = ""
    model: str = ""
    base_url: str = ""
    rounds: int = 2
    timeout: float = 60.0

    @staticmethod
    def from_env(env: dict | None = None) -> "Config":
        e = os.environ if env is None else env
        provider = e.get("DEBATE_PROVIDER", "ollama").strip().lower() or "ollama"
        key_var = {"anthropic": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY", "local": "LOCAL_API_KEY"}.get(provider)
        api_key = e.get(key_var, "") if key_var else ""
        default_model = {
            "anthropic": "claude-sonnet-4-5",
            "openai": "gpt-4o-mini",
            "ollama": "llama3.2",
            "local": "local-model",
        }.get(provider, "")
        default_url = {
            "anthropic": "https://api.anthropic.com",
            "openai": "https://api.openai.com/v1",
            "ollama": "http://localhost:11434",
            "local": "http://localhost:8080/v1",
        }.get(provider, "")
        return Config(
            provider=provider,
            api_key=api_key,
            model=e.get("DEBATE_MODEL", default_model),
            base_url=e.get("DEBATE_BASE_URL", default_url).rstrip("/"),
            rounds=max(1, int(e.get("DEBATE_ROUNDS", "2"))),
            timeout=float(e.get("DEBATE_TIMEOUT", "180" if provider in ("ollama", "local") else "60")),
        )
