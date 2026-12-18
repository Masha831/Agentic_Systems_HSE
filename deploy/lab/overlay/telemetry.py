"""Aggregate metrics only. Never record IDs, prompts, HTTP paths or media."""

import contextvars
import functools
import time

from prometheus_client import Counter, Gauge, Histogram

_current = contextvars.ContextVar("agent", default="other")
_fallback = contextvars.ContextVar("fallback", default=False)
AGENTS = ("interviewer", "archivist", "editor")
latency = (
    0.001,
    0.005,
    0.01,
    0.025,
    0.05,
    0.1,
    0.25,
    0.5,
    1,
    2,
    5,
    10,
    20,
    40,
    80,
    160,
)
agent_t = Histogram(
    "pomnu_agent_seconds", "Agent run latency", ["agent", "mode"], buckets=latency
)
agent_c = Counter(
    "pomnu_agent_runs", "Completed agent runs", ["agent", "mode", "outcome"]
)
llm_usage = Counter(
    "pomnu_llm_tokens", "Reported LLM token usage only", ["agent", "direction"]
)
http_c = Counter("pomnu_http_requests", "Finished requests", ["category", "status"])
http_t = Histogram("pomnu_http_seconds", "HTTP latency", ["category"], buckets=latency)
voice_t = Histogram(
    "pomnu_voice_seconds",
    "Completed speech operations",
    ["operation", "mode", "outcome"],
    buckets=latency,
)
lab_info = Gauge("pomnu_build_info", "Release and mode", ["version", "mode"])


def mark_fallback():
    _fallback.set(True)


def usage(response):
    stats = getattr(response, "usage", None)
    for field, direction in [
        ("prompt_tokens", "input"),
        ("completion_tokens", "output"),
    ]:
        val = getattr(stats, field, None)
        if type(val) is int and val >= 0:
            llm_usage.labels(_current.get(), direction).inc(val)


def observe_agent(fn):
    @functools.wraps(fn)
    async def call(self, *args, **kwargs):
        from . import config

        name = self.name if self.name in AGENTS else "other"
        mode = "mock" if config.MOCK else "live"
        before = _current.set(name)
        initial = _fallback.set(False)
        start = time.monotonic()
        outcome = "error"
        try:
            result = await fn(self, *args, **kwargs)
            outcome = "fallback" if _fallback.get() else "ok"
            return result
        finally:
            agent_t.labels(name, mode).observe(time.monotonic() - start)
            agent_c.labels(name, mode, outcome).inc()
            _current.reset(before)
            _fallback.reset(initial)

    return call


def observe_speech(fn):
    @functools.wraps(fn)
    async def call(*args, **kwargs):
        from . import config

        op = "stt" if fn.__name__ == "transcribe" else "tts"
        mock = config.STT_MOCK if op == "stt" else config.TTS_MOCK
        start = time.monotonic()
        outcome = "error"
        try:
            result = await fn(*args, **kwargs)
            outcome = "ok"
            return result
        finally:
            voice_t.labels(op, "mock" if mock else "live", outcome).observe(
                time.monotonic() - start
            )

    return call


class AggregateHTTP:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if scope["type"] != "http" or path == "/api/health":
            return await self.app(scope, receive, send)
        category = (
            "api"
            if path.startswith("/api/")
            else "media"
            if path.startswith("/media/")
            else "ui"
        )
        code = "5xx"
        t = time.monotonic()

        async def wrapped(msg):
            nonlocal code
            if msg["type"] == "http.response.start":
                code = f"{msg['status'] // 100}xx"
            await send(msg)

        try:
            return await self.app(scope, receive, wrapped)
        finally:
            http_c.labels(category, code).inc()
            http_t.labels(category).observe(time.monotonic() - t)
