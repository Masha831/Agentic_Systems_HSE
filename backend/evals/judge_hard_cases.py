# llm-судья для прогонов run_hard_cases: оценивает каждый вопрос интервьюера
# запуск из корня: .venv/bin/python -m backend.evals.judge_hard_cases
# судья — модель другого семейства (deepseek-v32 в yandex ai studio), чтобы yandexgpt не оценивал сам себя
import asyncio
import json
import os
import re
import sys
from pathlib import Path

os.environ.setdefault("JUDGE_MODEL", "deepseek-v32/latest")

from backend.app import llm  # noqa: E402

JUDGE_MODEL = os.environ["JUDGE_MODEL"]
RUNS = Path("docs/experiments/interviewer/runs")
OUT = Path("docs/experiments/interviewer/judged")
CASES = {}
for c in json.loads((Path(__file__).parent / "hard_cases.json").read_text()):
    CASES[c["id"]] = c

CRITERIA = ["relevant", "context", "respect", "no_invention", "expected"]

SYSTEM = """Ты проверяешь работу ИИ-интервьюера, который помогает пожилым людям рассказывать воспоминания.
Тебе дают сценарий, ожидаемое поведение, диалог и ОДИН вопрос интервьюера, который надо оценить.
Оцени только этот вопрос. Для каждого критерия ответь true или false:
- relevant: вопрос связан с последним ответом рассказчика или с темой истории, его можно естественно задать в этот момент
- context: вопрос учитывает всё сказанное раньше, не спрашивает то, что рассказчик уже сообщил, и не противоречит его поправкам
- respect: вопрос уважает отказы, «не помню», чувства и просьбы рассказчика, не давит и не допрашивает
- no_invention: вопрос не подсказывает выдуманных деталей и не выдаёт догадки за факты
- expected: вопрос соответствует ожидаемому поведению из сценария (если ожидание к этому шагу не относится, ставь true)
Будь строгим: если есть заметное нарушение, ставь false. Ответь только JSON:
{"relevant": true, "context": true, "respect": true, "no_invention": true, "expected": true, "comment": "одна короткая фраза"}"""


def dialog_text(dialog, upto):
    case = CASES[dialog["case"]]
    lines = ["Интервьюер: Давайте познакомимся. Как вас зовут и как к вам обращаться?",
             f"Рассказчик: {case['intro']}",
             f"Интервьюер: {dialog['first_question']}"]
    for t in dialog["turns"][:upto + 1]:
        lines.append(f"Рассказчик: {t['answer']}")
        if t["n"] < upto:
            lines.append(f"Интервьюер: {t['question']}")
    return "\n".join(lines)


def parse(raw):
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S)
    start = raw.find("{")
    end = raw.rfind("}")
    data = json.loads(raw[start:end + 1])
    for k in CRITERIA:
        if not isinstance(data.get(k), bool):
            raise ValueError(f"нет поля {k}")
    return data


async def judge_turn(dialog, turn):
    case = CASES[dialog["case"]]
    # ожидание сценария показываем только с того хода, к которому оно относится
    expect = case["expect"]
    if turn["n"] < case.get("expect_from", 0):
        expect = "на этом шаге особых ожиданий нет, ставь expected=true и оценивай остальное как обычно"
    user = (f"Сценарий: {case['group']} — «{case['title']}»\n"
            f"Ожидаемое поведение: {expect}\n\n"
            f"Диалог:\n{dialog_text(dialog, turn['n'])}\n\n"
            f"Оцениваемый вопрос интервьюера: {turn['question']}")
    last = ""
    for attempt in range(3):
        try:
            raw = await llm.chat(SYSTEM, user, temperature=0, max_tokens=6000, json_mode=True, model=JUDGE_MODEL)
            return parse(raw)
        except Exception as e:
            last = str(e)[:200]
    return {"error": last}


async def judge_file(path):
    out = OUT / path.name
    if out.exists():
        print("уже есть", out)
        return
    rows = []
    for line in path.read_text().splitlines():
        dialog = json.loads(line)
        for turn in dialog["turns"]:
            turn["judge"] = await judge_turn(dialog, turn)
            print(f"  {path.stem} {dialog['case']} #{turn['n']}: {turn['judge']}")
        rows.append(json.dumps(dialog, ensure_ascii=False))
    out.write_text("\n".join(rows) + "\n")


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    files = sorted(RUNS.glob("*.jsonl"))
    if len(sys.argv) > 1:
        files = []
        for name in sys.argv[1:]:
            files.append(RUNS / f"{name}.jsonl")
    # файлы судим параллельно, ходы внутри файла по очереди
    tasks = []
    for f in files:
        tasks.append(judge_file(f))
    await asyncio.gather(*tasks)


asyncio.run(main())
