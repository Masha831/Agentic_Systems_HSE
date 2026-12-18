"""Verify the local app identity and mock modes before sending any synthetic data."""

import json
import re
import sys
import time
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check(target, version):
    if not re.fullmatch("[a-f0-9]{7}", version):
        raise ValueError("Expected seven characters of Git SHA")
    port = {"candidate": 18442, "app": 18441}[target]
    url = f"http://127.0.0.1:{port}"
    client = build_opener(ProxyHandler({}), NoRedirect())
    for _ in range(40):
        try:
            with client.open(url + "/api/health", timeout=3) as response:
                result = json.load(response)
            if (
                result.get("version") != version
                or result.get("tts_available") is not False
                or any(result.get(k) is not True for k in ("ok", "mock", "stt_mock"))
            ):
                raise SystemExit("Unexpected version or readiness mode")
            with client.open(url + "/", timeout=3) as response:
                page = response.read(200000).decode()
            if "Помню" not in page or "assets/app.js" not in page:
                raise SystemExit("Bad landing page")
            print(target, version, "HTTP + UI + mock mode OK")
            return
        except (OSError, ValueError):
            time.sleep(0.5)
    raise SystemExit("Health check timed out")


if __name__ == "__main__":
    check(*sys.argv[1:])
