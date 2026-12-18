import asyncio
from types import SimpleNamespace

from backend.app import telemetry
from prometheus_client import generate_latest


class Test:
    name = "editor"

    @telemetry.observe_agent
    async def f(self, action):
        if action == "fail":
            raise RuntimeError("private-sentinel-1437")
        if action == "fallback":
            telemetry.mark_fallback()
        telemetry.usage(
            SimpleNamespace(usage=SimpleNamespace(prompt_tokens=3, completion_tokens=2))
        )


async def test():
    t = Test()
    await t.f("fallback")
    await t.f("ok")
    try:
        await t.f("fail")
    except RuntimeError:
        pass
    else:
        raise AssertionError("Exception swallowed")
    data = generate_latest().decode()
    assert "private-sentinel-1437" not in data
    for status in ("error", "ok", "fallback"):
        assert (
            'pomnu_agent_runs_total{agent="editor",mode="mock",outcome="'
            + status
            + '"} 1.0'
            in data
        )
    assert 'pomnu_llm_tokens_total{agent="editor",direction="input"} 6.0' in data
    assert 'pomnu_llm_tokens_total{agent="editor",direction="output"} 4.0' in data
    print(
        "Telemetry labels, fallback, error and reported token counters OK (fixtures only)"
    )


asyncio.run(test())


async def private_http(scope, receive, send):
    await send({"type": "http.response.start", "status": 404})


async def noop(message):
    pass


async def check_http():
    wrapped = telemetry.AggregateHTTP(private_http)
    for path in (
        "/api/health",
        "/api/stories/private-sentinel-1437",
        "/media/private-sentinel-1437",
    ):
        await wrapped({"type": "http", "path": path}, None, noop)
    text = generate_latest().decode()
    assert "private-sentinel-1437" not in text
    for category in ("media", "api"):
        assert (
            f'pomnu_http_requests_total{{category="{category}",status="4xx"}} 1.0'
            in text
        )


asyncio.run(check_http())
