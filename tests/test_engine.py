import json
import threading
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from debate_room.cli import main
from debate_room.config import Config
from debate_room.engine import Recommendation, Turn, parse_recommendation, run_debate
from debate_room.providers import AnthropicProvider, MockProvider, OpenAIProvider, ProviderError, make_provider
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


def test_config_defaults_to_mock_without_key():
    cfg = Config.from_env({})
    assert cfg.provider == "mock" and cfg.rounds == 2
    assert isinstance(make_provider(cfg), MockProvider)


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
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Config(rounds=1)))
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
