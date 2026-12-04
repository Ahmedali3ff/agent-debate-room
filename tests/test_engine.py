import json
import threading
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from debate_room.cli import main
from debate_room.config import Config
from debate_room.engine import Recommendation, Turn, parse_recommendation, repair_json, run_debate
from debate_room.providers import AnthropicProvider, MockProvider, OllamaProvider, OpenAIProvider, ProviderError, make_provider
from debate_room.web import make_handler


def test_debate_yields_all_turns_then_recommendation():
    items = list(run_debate(MockProvider(), "Should I buy a car?", rounds=2))
    turns = [i for i in items if isinstance(i, Turn)]
    assert len(turns) == 6  # 3 personas x 2 rounds
    assert [t.speaker for t in turns[:3]] == ["Optimist", "Skeptic", "Financial Analyst"]
    assert isinstance(items[-1], Recommendation)
    assert items[-1].recommendation and items[-1].next_steps
    assert items[-1].confidence in ("low", "medium", "high")


def test_empty_decision_rejected():
    with pytest.raises(ValueError):
        list(run_debate(MockProvider(), "   "))


def test_parse_json_in_code_fence():
    raw = '```json\n{"recommendation":"Do it","pros":["a"],"confidence":"HIGH"}\n```'
    rec = parse_recommendation(raw)
    assert rec.recommendation == "Do it" and rec.pros == ["a"] and rec.confidence == "high"


def test_parse_falls_back_to_plain_text():
    rec = parse_recommendation("Just do it, honestly.")
    assert rec.recommendation == "Just do it, honestly."
    assert rec.confidence == "medium"


def test_parse_bad_confidence_defaults():
    assert parse_recommendation('{"recommendation":"x","confidence":"sure"}').confidence == "medium"


def test_config_defaults_to_local_ollama():
    cfg = Config.from_env({})
    assert (cfg.provider, cfg.model, cfg.base_url) == ("ollama", "llama3.2", "http://localhost:11434")
    assert isinstance(make_provider(cfg), OllamaProvider)
    assert isinstance(make_provider(Config.from_env({"DEBATE_PROVIDER": "mock"})), MockProvider)


def test_local_openai_compatible_needs_no_key():
    cfg = Config.from_env({"DEBATE_PROVIDER": "local"})
    assert cfg.base_url == "http://localhost:8080/v1"
    assert isinstance(make_provider(cfg), OpenAIProvider)


def test_config_reads_provider_key_and_model():
    cfg = Config.from_env({"DEBATE_PROVIDER": "anthropic", "ANTHROPIC_API_KEY": "k", "DEBATE_ROUNDS": "3", "DEBATE_MODEL": "m"})
    assert (cfg.api_key, cfg.model, cfg.rounds) == ("k", "m", 3)
    assert isinstance(make_provider(cfg), AnthropicProvider)
    cfg = Config.from_env({"DEBATE_PROVIDER": "openai", "OPENAI_API_KEY": "k", "DEBATE_BASE_URL": "http://x/v1/"})
    assert cfg.base_url == "http://x/v1"
    assert isinstance(make_provider(cfg), OpenAIProvider)


@pytest.mark.parametrize("provider", ["anthropic", "openai"])
def test_missing_key_gives_clear_error(provider):
    with pytest.raises(ProviderError, match="API_KEY"):
        make_provider(Config.from_env({"DEBATE_PROVIDER": provider}))


def test_unknown_provider():
    with pytest.raises(ProviderError):
        make_provider(Config(provider="nope"))


def test_cli_mock_text_and_json(monkeypatch, capsys):
    monkeypatch.setenv("DEBATE_PROVIDER", "mock")
    assert main(["Should I learn Rust?", "--rounds", "1"]) == 0
    out = capsys.readouterr().out
    assert "Optimist" in out and "Moderator's recommendation" in out
    assert main(["Should I learn Rust?", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert set(data) == {"recommendation", "summary", "pros", "cons", "risks", "next_steps", "confidence"}


def test_cli_reports_missing_key(monkeypatch, capsys):
    monkeypatch.setenv("DEBATE_PROVIDER", "openai")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert main(["Q?"]) == 1
    assert "OPENAI_API_KEY" in capsys.readouterr().err


def test_web_stream_and_health():
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Config(provider="mock", rounds=1)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    try:
        assert json.load(urllib.request.urlopen(base + "/health"))["ok"] is True
        assert b"Agent Debate Room" in urllib.request.urlopen(base + "/").read()
        body = urllib.request.urlopen(base + "/stream?q=Should+I+move%3F").read().decode()
        assert body.count("event: turn") == 3 and "event: result" in body
        empty = urllib.request.urlopen(base + "/stream?q=").read().decode()
        assert "event: problem" in empty
    finally:
        server.shutdown()


def _fake_llm(reply_for):
    from http.server import BaseHTTPRequestHandler

    class H(BaseHTTPRequestHandler):
        seen = []

        def log_message(self, *a):
            pass

        def do_POST(self):
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            H.seen.append((self.path, dict(self.headers), payload))
            body = json.dumps(reply_for(self.path)).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, H


def test_openai_provider_request_and_parse():
    srv, H = _fake_llm(lambda p: {"choices": [{"message": {"content": " hi "}}]})
    try:
        cfg = Config.from_env({"DEBATE_PROVIDER": "openai", "OPENAI_API_KEY": "sk-x", "DEBATE_BASE_URL": f"http://127.0.0.1:{srv.server_address[1]}"})
        assert make_provider(cfg).complete("sys", "usr") == "hi"
        path, headers, payload = H.seen[0]
        assert path == "/chat/completions" and headers["Authorization"] == "Bearer sk-x"
        assert payload["messages"][0] == {"role": "system", "content": "sys"}
    finally:
        srv.shutdown()


def test_anthropic_provider_request_and_parse():
    srv, H = _fake_llm(lambda p: {"content": [{"type": "text", "text": "ok"}]})
    try:
        cfg = Config.from_env({"DEBATE_PROVIDER": "anthropic", "ANTHROPIC_API_KEY": "k", "DEBATE_BASE_URL": f"http://127.0.0.1:{srv.server_address[1]}"})
        assert make_provider(cfg).complete("sys", "usr") == "ok"
        path, headers, payload = H.seen[0]
        assert path == "/v1/messages" and {k.lower(): v for k, v in headers.items()}["x-api-key"] == "k" and payload["system"] == "sys"
    finally:
        srv.shutdown()


def test_repair_json_handles_small_model_mistakes():
    assert repair_json('Sure! {"recommendation": "Go", "pros": ["a", "b",],}')["pros"] == ["a", "b"]
    assert repair_json("{'recommendation': 'Go', 'confidence': 'low'}")["confidence"] == "low"
    assert repair_json('{"recommendation": "Go", "pros": ["a", "b"')["pros"] == ["a", "b"]  # cut off
    assert repair_json("no json here") is None


def test_moderator_retries_once_when_not_json():
    class Flaky(MockProvider):
        moderator_calls = 0

        def complete(self, system, user, json_mode=False):
            if "neutral Moderator" in system:
                Flaky.moderator_calls += 1
                if Flaky.moderator_calls == 1:
                    return "I think you should do it."
            return super().complete(system, user, json_mode)

    rec = list(run_debate(Flaky(), "Move?", rounds=1))[-1]
    assert Flaky.moderator_calls == 2 and rec.structured and rec.next_steps


def test_plain_text_moderator_still_gives_a_recommendation():
    class Rambler(MockProvider):
        def complete(self, system, user, json_mode=False):
            return "Just do it." if "neutral Moderator" in system else super().complete(system, user, json_mode)

    rec = list(run_debate(Rambler(), "Move?", rounds=1))[-1]
    assert rec.recommendation == "Just do it." and not rec.structured


def test_persona_prefix_is_cleaned_and_context_is_short():
    seen = []

    class Spy(MockProvider):
        def complete(self, system, user, json_mode=False):
            seen.append(user)
            if "Optimist" in system:
                return "Optimist: Great idea."
            return super().complete(system, user, json_mode)

    items = list(run_debate(Spy(), "Move?", rounds=3))
    assert items[0].text == "Great idea."
    persona_prompts = [u for u in seen if "Your turn" in u]
    assert max(p.count("[") for p in persona_prompts) <= 4


def _ollama_server(reply):
    srv, H = _fake_llm(lambda p: reply)
    return srv, H


def test_ollama_provider_request_shape():
    srv, H = _ollama_server({"message": {"content": " hello "}})
    try:
        cfg = Config.from_env({"DEBATE_BASE_URL": f"http://127.0.0.1:{srv.server_address[1]}", "DEBATE_MODEL": "qwen2.5:3b"})
        p = make_provider(cfg)
        assert p.complete("sys", "usr") == "hello"
        assert p.complete("sys", "usr", json_mode=True) == "hello"
        (path, _, plain), (_, _, js) = H.seen
        assert path == "/api/chat" and plain["model"] == "qwen2.5:3b" and plain["stream"] is False
        assert "format" not in plain and js["format"] == "json"
    finally:
        srv.shutdown()


def test_ollama_not_running_gives_helpful_error():
    cfg = Config.from_env({"DEBATE_BASE_URL": "http://127.0.0.1:1"})
    with pytest.raises(ProviderError, match="Is it running"):
        make_provider(cfg).complete("s", "u")


def test_ollama_missing_model_gives_helpful_error(monkeypatch):
    from debate_room import providers

    def boom(*a, **k):
        raise ProviderError("HTTP 404 from x: model not found")

    monkeypatch.setattr(providers, "_post_json", boom)
    with pytest.raises(ProviderError, match="ollama pull llama3.2"):
        make_provider(Config.from_env({})).complete("s", "u")
