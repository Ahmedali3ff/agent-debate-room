"""Tiny streaming web UI (standard library only). Each turn is pushed as soon as it is produced."""

from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from .config import Config
from .engine import Turn, run_debate
from .providers import ProviderError, make_provider

PAGE = """<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent Debate Room</title>
<style>
body{font-family:system-ui,sans-serif;background:#0b1020;color:#e6e9f5;max-width:720px;margin:2rem auto;padding:0 1rem}
form{display:flex;gap:.5rem}input{flex:1;padding:.7rem;border-radius:8px;border:1px solid #2a3350;background:#121936;color:inherit}
button{padding:.7rem 1.1rem;border:0;border-radius:8px;background:#6d5efc;color:#fff;cursor:pointer}
.turn{margin:1rem 0;padding:.8rem 1rem;border-radius:10px;background:#121936;border-left:4px solid #6d5efc}
.turn b{display:block;font-size:.8rem;opacity:.7;margin-bottom:.3rem}
.rec{border-left-color:#2dd4bf}h3{margin:.6rem 0 .2rem}
</style>
<h1>Agent Debate Room</h1>
<form id=f><input id=q placeholder="Should I ...?" required><button>Debate</button></form>
<div id=out></div>
<script>
const out=document.getElementById('out');
function add(cls,head,body){const d=document.createElement('div');d.className='turn '+cls;const b=document.createElement('b');b.textContent=head;const p=document.createElement('div');p.style.whiteSpace='pre-wrap';p.textContent=body;d.append(b,p);out.append(d);return d}
document.getElementById('f').onsubmit=e=>{e.preventDefault();out.textContent='';
const es=new EventSource('/stream?q='+encodeURIComponent(document.getElementById('q').value));
es.addEventListener('turn',m=>{const t=JSON.parse(m.data);add('','Round '+t.round+' - '+t.speaker,t.text)});
es.addEventListener('result',m=>{const r=JSON.parse(m.data);let s=r.summary+'\\n';
for(const [k,l] of [['pros','Pros'],['cons','Cons'],['risks','Risks'],['next_steps','Next steps']])if(r[k].length)s+='\\n'+l+':\\n'+r[k].map(x=>'  - '+x).join('\\n');
add('rec','Recommendation (confidence: '+r.confidence+')',r.recommendation+'\\n\\n'+s);es.close()});
es.addEventListener('problem',m=>{add('rec','Error',JSON.parse(m.data).error);es.close()});
es.onerror=()=>es.close()};
</script>"""


def make_handler(cfg: Config):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # keep the console quiet
            pass

        def _send(self, code: int, ctype: str, body: bytes):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _event(self, name: str, data: dict):
            self.wfile.write(f"event: {name}\ndata: {json.dumps(data)}\n\n".encode("utf-8"))
            self.wfile.flush()

        def do_GET(self):
            url = urlparse(self.path)
            if url.path == "/":
                return self._send(200, "text/html; charset=utf-8", PAGE.encode("utf-8"))
            if url.path == "/health":
                return self._send(200, "application/json", b'{"ok": true}')
            if url.path != "/stream":
                return self._send(404, "text/plain", b"Not found")
            decision = (parse_qs(url.query).get("q") or [""])[0].strip()
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            try:
                for item in run_debate(make_provider(cfg), decision, cfg.rounds):
                    if isinstance(item, Turn):
                        self._event("turn", {"round": item.round, "speaker": item.speaker, "text": item.text})
                    else:
                        self._event("result", item.to_dict())
            except (ProviderError, ValueError) as exc:
                self._event("problem", {"error": str(exc)})
            except (BrokenPipeError, ConnectionResetError):
                pass

    return Handler


def serve(cfg: Config, port: int = 8000) -> None:
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(cfg))
    print(f"Agent Debate Room on http://127.0.0.1:{port} (provider: {cfg.provider})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
