#!/usr/bin/env python3
"""Two synthetic clients, on the loopback MOCK sandbox only."""

import http.cookiejar
import io
import json
import sys
import urllib.request as web
import uuid
import wave

from health import NoRedirect

root = "http://127.0.0.1:18441"


def client():
    return web.build_opener(
        web.ProxyHandler({}),
        NoRedirect(),
        web.HTTPCookieProcessor(http.cookiejar.CookieJar()),
    )


a, b = client(), client()


def call(c, route, data=None, kind="application/json"):
    if data is not None and not isinstance(data, bytes):
        data = json.dumps(data).encode()
    req = web.Request(
        root + route, data=data, headers={"Origin": root, "Content-Type": kind}
    )
    with c.open(req, timeout=12) as r:
        return json.load(r)


h = call(a, "/api/health")
assert (
    h["mock"] is True
    and h["stt_mock"] is True
    and h["ok"]
    and h["version"] == sys.argv[1][:7]
)
call(a, "/api/state")
title = "QA-" + uuid.uuid4().hex[:8]
s = call(a, "/api/stories", {"title": title, "narrator": "QA", "quick": True})
sid = s["id"]
base = "/api/stories/" + sid
call(
    a,
    base + "/answers",
    {
        "text": "Синтетический тест: в июне мы ехали в поезде и смотрели на лес.",
        "typed": True,
    },
)
blob = io.BytesIO()
with wave.open(blob, "wb") as f:
    f.setparams((1, 2, 8000, 0, "NONE", ""))
    f.writeframes(bytes(16000))
boundary = "lab" + uuid.uuid4().hex
body = (
    f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="silence.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode()
    + blob.getvalue()
    + f"\r\n--{boundary}--\r\n".encode()
)
voice = call(a, base + "/transcribe", body, "multipart/form-data; boundary=" + boundary)
assert voice["audio"].startswith("/media/")
chapter = call(a, base + "/chapters", {})["chapterId"]
assert chapter in call(a, "/api/state")["chapters"]
assert sid not in [s["id"] for s in call(b, "/api/state")["stories"]]
print(
    "Two synthetic clients: interview, silence/STT, chapter, reload, guest isolation OK"
)
