import os

from backend.app import config
from backend.app.main import app
from backend.app.telemetry import AggregateHTTP, lab_info
from prometheus_client import start_http_server

if not (config.MOCK and config.STT_MOCK and config.TTS_MOCK):
    raise RuntimeError("Sandbox requires MOCK for LLM and speech")
app.add_middleware(AggregateHTTP)
lab_info.labels(os.getenv("GIT_SHA", "unknown"), "mock").set(1)
# The exporter is reachable only inside the private Docker network.
start_http_server(9108)
