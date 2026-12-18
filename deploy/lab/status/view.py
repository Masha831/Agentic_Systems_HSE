import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

# Hard stop independent of the edge; do not extend without approval.
UNTIL = datetime.fromisoformat("2026-12-20T21:00:00+03:00").timestamp()


PAGE = Path("/export/index.html")


class View(BaseHTTPRequestHandler):
    server_version = "Pomnu"
    sys_version = ""

    def log_message(self, *args):
        pass

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        now = time.time()
        page = PAGE
        code = 404
        body = b"Not found"
        if self.path == "/":
            if now >= UNTIL:
                code, body = 410, "Временный доступ завершён.".encode()
            elif not page.exists() or now - page.stat().st_mtime > 150:
                code, body = 503, "Нет свежих данных мониторинга.".encode()
            else:
                code, body = 200, page.read_bytes()
        self.send_response(code)
        self.send_header(
            "Content-Type",
            "text/html; charset=utf-8" if code == 200 else "text/plain; charset=utf-8",
        )
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 8080), View).serve_forever()
