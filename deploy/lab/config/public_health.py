"""Only the public, stateless readiness endpoint. Reject redirects and arbitrary targets."""

import http.client
import json
import re
import time
from http.server import BaseHTTPRequestHandler, HTTPServer


def collect():
    out = []
    ok = 0
    start = time.monotonic()
    conn = http.client.HTTPSConnection("pomnu.teleport.arklual.dev", timeout=7)
    try:
        conn.request(
            "GET",
            "/api/health",
            headers={"Accept": "application/json", "User-Agent": "PomnuLab/1.0"},
        )
        r = conn.getresponse()
        if (
            r.status != 200
            or r.getheader("Content-Type", "").split(";")[0] != "application/json"
        ):
            raise ValueError()
        h = json.loads(r.read(4097))
        sha = h.get("version")
        if not isinstance(sha, str) or not re.fullmatch("[0-9a-f]{7,40}", sha):
            raise ValueError()
        rows = ['pomnu_public_info{version="' + sha + '"} 1']
        for k in ("mock", "stt_mock", "live_stt", "tts_available"):
            if type(h.get(k)) is not bool:
                raise ValueError()
            rows.append(f"pomnu_public_{k} {int(h[k])}")
        if type(h.get("fallbacks")) is not int or h["fallbacks"] < 0:
            raise ValueError()
        rows.append(f"pomnu_public_fallbacks_total {h['fallbacks']}")
        out = rows
        ok = int(h.get("ok") is True)
    except (OSError, http.client.HTTPException, ValueError, AttributeError):
        ok = 0
    finally:
        conn.close()
    out.extend(
        [
            f"pomnu_public_ready {ok}",
            f"pomnu_public_probe_seconds {time.monotonic() - start:.4f}",
        ]
    )
    return ("\n".join(out) + "\n").encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        return

    def do_GET(self):
        if self.path != "/metrics":
            return self.send_error(404)
        blob = collect()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; version=0.0.4")
        self.send_header("Content-Length", str(len(blob)))
        self.end_headers()
        self.wfile.write(blob)


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 9301), Handler).serve_forever()
