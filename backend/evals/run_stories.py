"""Run both agents on synthetic stories in an isolated DB. See docs/experiments/stories."""
import argparse
import asyncio
import hashlib
import json
import os
import tempfile
from pathlib import Path

CASES = Path(__file__).with_name("story_cases.json")


def load_cases():
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    if len({c["id"] for c in cases}) != len(cases):
        raise ValueError("Duplicate case")
    return cases


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


async def run(path, check):
    from backend.app import config
    from backend.app.agents.archivist import archivist
    from backend.app.agents.editor import editor
    from backend.app.models import ArchivistResult, Story

    cases = load_cases()
    for c in cases:
        gold = c["gold"]["archivist"]
        ref = ArchivistResult(add=gold, links=gold["links"])
        people = {p.id for p in ref.add.people} | {c["story"]["narratorId"]}
        places = {p.id for p in ref.add.places}
        if (any({l.a, l.b} - people for l in ref.links)
                or any(set(e.people) - people or e.place not in places for e in ref.add.events)):
            raise ValueError(c["id"])
        Story(id=c["id"], **c["story"])
    print(len(cases), "stories,", sum(len(c["gold"]["editor"]["facts"]) for c in cases), "facts")
    if check:
        return
    if config.MOCK or config.AGENT_FALLBACK:
        raise SystemExit("Real model required. Check .env and disable MOCK.")
    meta = {"dataset": digest(cases), "provider": config.LLM_PROVIDER,
            "reasoning": config.LLM_REASONING,
            "models": {a.name: a.model or config.LLM_MODEL for a in (archivist, editor)},
            "temperatures": {a.name: a.temperature for a in (archivist, editor)}}
    print(meta, flush=True)
    records = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            if row["meta"] != meta:
                raise ValueError("Different dataset or model. Choose a new output file.")
            records[row["id"]] = row

    # Store only agent traces in temporary SQLite. Each story starts with its narrator.
    limit = asyncio.Semaphore(3)
    stop = asyncio.Event()
    async def one(c):
        sid = c["id"]
        async with limit:
            if stop.is_set():
                return
            story = Story(id=sid, **c["story"]).model_dump()
            ctx = {"story": story, "question": c["question"], "answer": c["answer"],
                   "people": {story["narratorId"]: {"name": story["narrator"], "narrator": True,
                               "role": "Рассказчица" if story["narratorGender"] == "f" else "Рассказчик"}},
                   "places": {}, "events": [],
                   "session_sources": {"s1": {"q": c["question"], "text": c["answer"]}}}
            row = records.setdefault(sid, {"id": sid, "meta": meta})
            for agent in (archivist, editor):
                if agent.name not in row:
                    try:
                        result = await agent.run(ctx)
                    except Exception as exc:
                        cause = exc.__cause__ or exc
                        status = getattr(cause, "status_code", None)
                        print(sid, agent.name, type(cause).__name__, status, flush=True)
                        if status and 400 <= status < 500:
                            stop.set()
                            message = getattr(cause, "message", "").split('"metadata"')[0]
                            for key in (config.OPENROUTER_API_KEY, config.YANDEX_API_KEY):
                                if key:
                                    message = message.replace(key, "***")
                            print(message[:300], flush=True)
                        return
                    row[agent.name] = result.model_dump(exclude_defaults=True)
                    # Persist after each call, so a failed Editor does not require re-running Archivist.
                    tmp = path.with_suffix(".tmp")
                    tmp.write_text("".join(json.dumps(records[x["id"]], ensure_ascii=False) + "\n"
                                           for x in cases if x["id"] in records), encoding="utf-8")
                    tmp.replace(path)
                    print(sid, agent.name, flush=True)
                if agent is archivist:
                    add = ArchivistResult.model_validate(row[agent.name]).add
                    ctx["people"].update({p.id: p.model_dump() for p in add.people})
                    ctx["places"].update({p.id: p.model_dump() for p in add.places})

    await one(cases[0])
    if "editor" in records[cases[0]["id"]]:
        await asyncio.gather(*(one(c) for c in cases[1:]))
    if any("editor" not in records.get(c["id"], {}) for c in cases):
        raise SystemExit("Incomplete run. Re-run with the same path to resume.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path("stories.jsonl"))
    parser.add_argument("--check", action="store_true", help="Validate dataset offline")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(DB_PATH=f"{tmp}/eval.sqlite", MEDIA_DIR=f"{tmp}/media", AGENT_FALLBACK="0")
        asyncio.run(run(args.out, args.check))
