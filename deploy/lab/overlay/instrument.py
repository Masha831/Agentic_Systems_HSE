from pathlib import Path
from shutil import copyfile

base = Path("backend/app")
if (base / "telemetry.py").exists():
    raise RuntimeError("Upstream now has telemetry; review the sandbox integration")
copyfile("overlay/telemetry.py", base / "telemetry.py")


def change(filename, old, new):
    file = base / filename
    text = file.read_text()
    if text.count(old) != 1:
        raise RuntimeError(f"Integration point changed in {file}")
    file.write_text(text.replace(old, new))


change(
    "agents/base.py",
    "from .. import config, llm, store",
    "from .. import config, llm, store\nfrom ..telemetry import observe_agent, mark_fallback",
)
change(
    "agents/base.py",
    "    async def run(self, ctx:",
    "    @observe_agent\n    async def run(self, ctx:",
)
change(
    "agents/base.py",
    "                FALLBACKS += 1",
    "                FALLBACKS += 1\n                mark_fallback()",
)
change(
    "llm.py",
    "    if not r.choices:",
    "    from .telemetry import usage\n    usage(r)\n    if not r.choices:",
)
change(
    "speech.py",
    "async def transcribe(path:",
    "from .telemetry import observe_speech\n\n@observe_speech\nasync def transcribe(path:",
)
change(
    "speech.py",
    "async def synthesize(text:",
    "@observe_speech\nasync def synthesize(text:",
)
