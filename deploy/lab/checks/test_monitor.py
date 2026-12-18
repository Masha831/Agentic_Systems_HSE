"""Probe allowlist, invalid responses and summary access; no external requests."""

import http.client
import json
import tempfile
import threading
import time
import unittest
from http.server import HTTPServer
from pathlib import Path
from unittest.mock import patch

from config.public_health import collect
from status import view


class HealthTests(unittest.TestCase):
    def setUp(self):
        connect = patch("http.client.HTTPSConnection")
        self.addCleanup(connect.stop)
        self.conn = connect.start().return_value
        self.response = self.conn.getresponse.return_value
        self.response.status = 200
        self.response.getheader.return_value = "application/json"
        self.health = {
            "ok": True,
            "version": "a1b2c3d",
            "mock": False,
            "stt_mock": False,
            "live_stt": True,
            "tts_available": True,
            "fallbacks": 2,
            "provider": "do-not-export",
        }

    def probe(self):
        self.response.read.return_value = json.dumps(self.health).encode()
        metrics = collect().decode()
        self.assertNotIn("do-not-export", metrics)
        self.conn.close.assert_called()
        return metrics

    def test_fixed_endpoint_and_fields(self):
        metrics = self.probe()
        self.assertEqual(self.conn.request.call_args.args, ("GET", "/api/health"))
        self.assertIn("pomnu_public_ready 1", metrics)
        self.assertIn("pomnu_public_fallbacks_total 2", metrics)

    def test_malformed_health_never_looks_ready(self):
        for k, v in [("mock", 0), ("fallbacks", -1), ("version", "do-not-export")]:
            with self.subTest(field=k), patch.dict(self.health, {k: v}):
                self.assertIn("pomnu_public_ready 0", self.probe())
        self.response.status = 302
        self.assertIn("pomnu_public_ready 0", self.probe())


class StatusTests(unittest.TestCase):
    def test_only_fresh_summary_before_deadline(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            HTTPServer(("127.0.0.1", 0), view.View) as server,
        ):
            page = Path(tmp) / "index.html"
            now = time.time()
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def request(path="/"):
                conn = http.client.HTTPConnection(*server.server_address, timeout=2)
                try:
                    conn.request("GET", path)
                    res = conn.getresponse()
                    self.assertEqual(res.getheader("Cache-Control"), "no-store")
                    return res.status, res.read()
                finally:
                    conn.close()

            try:
                with (
                    patch.object(view, "PAGE", page),
                    patch.object(view, "UNTIL", now + 300),
                ):
                    self.assertEqual(request()[0], 503)
                    page.write_text("summary")
                    self.assertEqual(request(), (200, b"summary"))
                    self.assertEqual(request("/metrics")[0], 404)
                    with patch.object(view.time, "time", return_value=now + 155):
                        self.assertEqual(request()[0], 503)
                    with patch.object(view.time, "time", return_value=now + 300):
                        self.assertEqual(request()[0], 410)
            finally:
                server.shutdown()
                thread.join()
