# эксперимент с интервьюером: 15 трудных сценариев, три конфигурации
# запуск из корня: .venv/bin/python -m backend.evals.run_hard_cases base 1
# конфигурации: base (yandexgpt-5.1 + память), no-tools (без инструментов памяти), lite (yandexgpt-lite + память)
# результат: docs/experiments/interviewer/runs/<конфиг>-<повтор>.jsonl, потом judge_hard_cases.py и report_hard_cases.py
import asyncio
import json
import os
import sys
import time
from pathlib import Path

config_name = sys.argv[1] if len(sys.argv) > 1 else "base"
rep = sys.argv[2] if len(sys.argv) > 2 else "1"
only = sys.argv[3:]

# настройки нужно выставить до импорта приложения
if config_name == "lite":
    os.environ["INTERVIEWER_MODEL"] = "yandexgpt-lite/latest"
os.environ["MOCK"] = "0"
# сбой модели не роняет прогон, но виден в журнале как fallback
os.environ["AGENT_FALLBACK"] = "1"
os.environ["DB_PATH"] = f"backend/data/hard-{config_name}-{rep}.sqlite3"
Path(os.environ["DB_PATH"]).unlink(missing_ok=True)

from backend.app import config, orchestrator, store  # noqa: E402
from backend.app.agents import interviewer as interviewer_module  # noqa: E402

if config_name == "no-tools":
    interviewer_module.MAX_TOOL_CALLS = 0

CASES = json.loads((Path(__file__).parent / "hard_cases.json").read_text())
OUT = Path("docs/experiments/interviewer/runs")


def new_traces(sid, seen):
    # записи журнала агентов, которые появились после прошлого хода
    fresh = []
    for tid, t in store.list_("trace", sid).items():
        if tid not in seen:
            seen.add(tid)
            fresh.append(t)
    return fresh


def turn_info(traces):
    info = {"ms": 0, "tools": [], "fallback": False, "archivist_fallback": False, "model": ""}
    for t in traces:
        if t["agent"] == "interviewer":
            info["ms"] += t["ms"]
            info["model"] = t["model"]
            for call in t.get("tool_calls", []):
                info["tools"].append(call["tool"])
            if t["fallback"]:
                info["fallback"] = True
        if t["agent"] == "archivist" and t["fallback"]:
            info["archivist_fallback"] = True
    return info


async def run_case(case):
    s = await orchestrator.create_story({"type": "family", "title": case["title"],
                                         "narrator": case["narrator"], "relation": case["relation"]})
    sid = s["id"]
    seen = set()
    r = await orchestrator.answer(sid, case["intro"])
    new_traces(sid, seen)
    dialog = {"case": case["id"], "config": config_name, "rep": rep, "first_question": r["question"]["text"], "turns": []}
    for i, turn in enumerate(case["turns"]):
        t0 = time.time()
        if isinstance(turn, dict) and turn.get("skip"):
            r = await orchestrator.skip(sid, declined=True)
            said = "[нажата кнопка «Не хочу об этом»]"
        elif isinstance(turn, dict) and turn.get("break"):
            await orchestrator.assemble(sid)
            q = await orchestrator.get_question(sid)
            r = {"question": q}
            said = "[глава собрана, рассказчик вернулся через неделю]"
        else:
            r = await orchestrator.answer(sid, turn)
            said = turn
        row = {"n": i, "answer": said, "question": r["question"]["text"], "why": r["question"].get("why", ""),
               "total_ms": int((time.time() - t0) * 1000)}
        row.update(turn_info(new_traces(sid, seen)))
        dialog["turns"].append(row)
        print(f"  {case['id']} #{i}: {row['question']}  ({row['ms']} мс, память: {row['tools']}{', FALLBACK' if row['fallback'] else ''})")
    return dialog


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{config_name}-{rep}.jsonl"
    path.unlink(missing_ok=True)
    print(f"конфигурация {config_name}, повтор {rep}, модель интервьюера {config.AGENT_MODELS['interviewer'] or config.LLM_MODEL}, "
          f"инструментов памяти {interviewer_module.MAX_TOOL_CALLS}")
    for case in CASES:
        if only and case["id"] not in only:
            continue
        try:
            dialog = await run_case(case)
        except Exception as e:
            dialog = {"case": case["id"], "config": config_name, "rep": rep, "error": f"{type(e).__name__}: {e}"[:300], "turns": []}
            print(f"  {case['id']}: ОШИБКА {dialog['error']}")
        with path.open("a") as f:
            f.write(json.dumps(dialog, ensure_ascii=False) + "\n")


asyncio.run(main())
