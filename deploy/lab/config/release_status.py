import pathlib
import re
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path != "/metrics":
            return self.send_error(404)
        out = []
        for name in [
            "backup_timestamp_seconds",
            "restore_test_timestamp_seconds",
            "release_success",
            "rollback_timestamp_seconds",
        ]:
            p = pathlib.Path("/status") / name
            v = p.read_text().strip() if p.is_file() else "0"
            if re.fullmatch("[0-9]{1,12}", v):
                out.append("pomnu_lab_" + name + " " + v)
        data = ("\n".join(out) + "\n").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; version=0.0.4")
        self.end_headers()
        self.wfile.write(data)


HTTPServer(("0.0.0.0", 9302), Handler).serve_forever()
