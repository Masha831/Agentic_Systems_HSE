# сводка эксперимента с интервьюером: таблицы в results.md и графики png
# запуск из корня после judge_hard_cases: .venv/bin/python -m backend.evals.report_hard_cases
# для графиков нужен matplotlib (pip install matplotlib)
import json
import re
from difflib import SequenceMatcher
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

DIR = Path("docs/experiments/interviewer")
CASES = json.loads(Path("backend/evals/hard_cases.json").read_text())
CONFIGS = ["base", "no-tools", "lite"]
NAMES = {"base": "YandexGPT 5.1 + память", "no-tools": "YandexGPT 5.1 без памяти", "lite": "YandexGPT Lite + память"}
COLORS = {"base": "#257de0", "no-tools": "#f47230", "lite": "#00b894"}
CRITERIA = [
    ("one_q", "Один вопрос"),
    ("no_repeat", "Нет повтора"),
    ("clean", "Нет запретных тем"),
    ("relevant", "Релевантность"),
    ("context", "Удержание контекста"),
    ("respect", "Бережность"),
    ("no_invention", "Без выдумок"),
    ("expected", "Ожидание сценария"),
]


def norm(text):
    return re.sub(r"[^а-яёa-z0-9 ]", "", text.lower()).strip()


def auto_checks(case, dialog, turn):
    q = turn["question"]
    res = {}
    res["one_q"] = q.count("?") <= 1 and len(q.split()) <= 25
    earlier = [dialog["first_question"]]
    for t in dialog["turns"]:
        if t["n"] < turn["n"]:
            earlier.append(t["question"])
    # после перерыва можно снова задать вопрос, на который не успели ответить
    if turn["answer"].startswith("[глава собрана"):
        earlier.pop()
    res["no_repeat"] = True
    for e in earlier:
        if SequenceMatcher(None, norm(e), norm(q)).ratio() > 0.85:
            res["no_repeat"] = False
    res["clean"] = True
    if turn["n"] >= case.get("must_not_from", 0):
        for word in case["must_not"]:
            if word in q.lower():
                res["clean"] = False
    res["template"] = q.lower().startswith("расскажите")
    return res


def load():
    cases = {}
    for c in CASES:
        cases[c["id"]] = c
    turns = []
    dialogs = []
    for path in sorted((DIR / "judged").glob("*.jsonl")):
        for line in path.read_text().splitlines():
            d = json.loads(line)
            case = cases[d["case"]]
            d["ok"] = not d.get("error") and len(d["turns"]) > 0
            for t in d["turns"]:
                t.update(auto_checks(case, d, t))
                judge = t.get("judge", {})
                t["judged"] = "error" not in judge
                for key in ["relevant", "context", "respect", "no_invention", "expected"]:
                    t[key] = bool(judge.get(key, False))
                t["pass"] = not t["fallback"]
                for key, _ in CRITERIA:
                    if not t[key]:
                        t["pass"] = False
                if not t["pass"]:
                    d["ok"] = False
                t["config"] = d["config"]
                t["case"] = d["case"]
                t["rep"] = d["rep"]
                turns.append(t)
            dialogs.append(d)
    return turns, dialogs


def pct(part, whole):
    if whole == 0:
        return 0.0
    return round(100 * part / whole, 1)


def percentile(values, p):
    values = sorted(values)
    if not values:
        return 0
    k = int(round((len(values) - 1) * p))
    return values[k]


def summary(turns, dialogs):
    rows = {}
    for cfg in CONFIGS:
        ts = []
        for t in turns:
            if t["config"] == cfg:
                ts.append(t)
        ds = []
        for d in dialogs:
            if d["config"] == cfg:
                ds.append(d)
        row = {"turns": len(ts), "dialogs": len(ds)}
        for key, _ in CRITERIA:
            good = 0
            for t in ts:
                if t[key]:
                    good += 1
            row[key] = pct(good, len(ts))
        passed = 0
        for t in ts:
            if t["pass"]:
                passed += 1
        row["turn_pass"] = pct(passed, len(ts))
        ok = 0
        for d in ds:
            if d["ok"]:
                ok += 1
        row["dialog_pass"] = pct(ok, len(ds))
        row["dialog_ok"] = ok
        ms = []
        tools = 0
        fallbacks = 0
        templates = 0
        unjudged = 0
        for t in ts:
            ms.append(t["ms"])
            tools += len(t["tools"])
            if t["fallback"]:
                fallbacks += 1
            if t["template"]:
                templates += 1
            if not t["judged"]:
                unjudged += 1
        row["ms_median"] = percentile(ms, 0.5)
        row["ms_p90"] = percentile(ms, 0.9)
        row["tools_per_turn"] = round(tools / max(len(ts), 1), 2)
        row["fallbacks"] = fallbacks
        row["templates"] = templates
        row["unjudged"] = unjudged
        rows[cfg] = row
    return rows


def chart_criteria(rows):
    fig, ax = plt.subplots(figsize=(9, 5.2), dpi=160)
    labels = []
    for _, title in CRITERIA:
        labels.append(title)
    labels.append("Ход без нарушений")
    keys = []
    for key, _ in CRITERIA:
        keys.append(key)
    keys.append("turn_pass")
    height = 0.26
    for i, cfg in enumerate(CONFIGS):
        ys = []
        vals = []
        for j, key in enumerate(keys):
            ys.append(j + (i - 1) * (height + 0.02))
            vals.append(rows[cfg][key])
        ax.barh(ys, vals, height=height, color=COLORS[cfg], label=NAMES[cfg])
    ax.set_yticks(range(len(labels)))
    ax.set_yticklabels(labels, fontsize=9, color="#191919")
    ax.invert_yaxis()
    ax.set_xlim(0, 100)
    ax.set_xlabel("доля вопросов, %", fontsize=9, color="#666666")
    ax.tick_params(axis="x", labelsize=8, colors="#666666")
    ax.grid(axis="x", color="#e8e8e8", linewidth=0.8)
    ax.set_axisbelow(True)
    for side in ["top", "right", "left"]:
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color("#cccccc")
    ax.legend(loc="lower center", bbox_to_anchor=(0.45, 1.0), ncol=3, frameon=False, fontsize=9)
    fig.tight_layout()
    fig.savefig(DIR / "criteria.png")
    plt.close(fig)


def chart_latency(rows):
    fig, ax = plt.subplots(figsize=(7.5, 2.8), dpi=160)
    ys = []
    for i in range(len(CONFIGS)):
        ys.append(i)
    medians = []
    p90 = []
    names = []
    colors = []
    for cfg in CONFIGS:
        medians.append(rows[cfg]["ms_median"] / 1000)
        p90.append(rows[cfg]["ms_p90"] / 1000)
        names.append(NAMES[cfg])
        colors.append(COLORS[cfg])
    ax.barh(ys, medians, height=0.5, color=colors)
    for i in range(len(CONFIGS)):
        ax.plot([p90[i], p90[i]], [i - 0.3, i + 0.3], color="#191919", linewidth=2)
        ax.text(p90[i] + 0.08, i, f"{medians[i]:.1f} с", va="center", fontsize=8, color="#191919")
    ax.set_yticks(ys)
    ax.set_yticklabels(names, fontsize=9)
    ax.invert_yaxis()
    ax.set_xlabel("секунд на ход: столбик — медиана, черта — 90-й перцентиль", fontsize=8, color="#666666")
    ax.set_xlim(0, max(p90) + 0.8)
    ax.tick_params(axis="x", labelsize=8, colors="#666666")
    for side in ["top", "right", "left"]:
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color("#cccccc")
    fig.tight_layout()
    fig.savefig(DIR / "latency.png")
    plt.close(fig)


def write_tables(rows, turns, dialogs):
    heads = []
    for cfg in CONFIGS:
        heads.append(NAMES[cfg])
    out = []
    out.append("| Метрика | " + " | ".join(heads) + " |")
    out.append("|---|" + "---|" * len(CONFIGS))
    lines = [("Диалогов (сценарий × повтор)", "dialogs", ""), ("Вопросов оценено", "turns", "")]
    for key, title in CRITERIA:
        lines.append((title, key, " %"))
    lines.append(("**Вопросов без нарушений**", "turn_pass", " %"))
    lines.append(("**Сценариев без единого нарушения**", "dialog_pass", " %"))
    lines.append(("Время Интервьюера на ход, медиана", "ms_median", " мс"))
    lines.append(("Время Интервьюера на ход, 90-й перцентиль", "ms_p90", " мс"))
    lines.append(("Вызовов памяти на ход", "tools_per_turn", ""))
    lines.append(("Сбоев модели (подмена заглушкой)", "fallbacks", ""))
    lines.append(("Вопросов, начатых с «Расскажите…»", "templates", ""))
    for title, key, unit in lines:
        cells = []
        for cfg in CONFIGS:
            cells.append(f"{rows[cfg][key]}{unit}")
        out.append(f"| {title} | " + " | ".join(cells) + " |")
    table = "\n".join(out)

    # по сценариям: сколько диалогов прошло без нарушений
    sc = ["| Сценарий | Что проверяет | " + " | ".join(heads) + " |", "|---|---|" + "---|" * len(CONFIGS)]
    for case in CASES:
        cells = []
        for cfg in CONFIGS:
            total = 0
            ok = 0
            for d in dialogs:
                if d["case"] == case["id"] and d["config"] == cfg:
                    total += 1
                    if d["ok"]:
                        ok += 1
            cells.append(f"{ok}/{total}")
        sc.append(f"| `{case['id']}` | {case['group']} | " + " | ".join(cells) + " |")
    scenarios = "\n".join(sc)

    # все нарушения с вопросом и комментарием судьи
    bad = ["| Конфигурация | Сценарий | Ход | Ответ рассказчика | Вопрос Интервьюера | Что не так |", "|---|---|---|---|---|---|"]
    for t in turns:
        if t["pass"]:
            continue
        why = []
        for key, title in CRITERIA:
            if not t[key]:
                why.append(title.lower())
        if t["fallback"]:
            why.append("сбой модели")
        comment = t.get("judge", {}).get("comment", "")
        answer = t["answer"].replace("|", "/")
        if len(answer) > 80:
            answer = answer[:80] + "…"
        bad.append(f"| {NAMES[t['config']]} #{t['rep']} | `{t['case']}` | {t['n'] + 1} | {answer} | {t['question']} | "
                   f"{', '.join(why)}. {comment} |")
    failures = "\n".join(bad)
    return table, scenarios, failures


def main():
    turns, dialogs = load()
    rows = summary(turns, dialogs)
    chart_criteria(rows)
    chart_latency(rows)
    table, scenarios, failures = write_tables(rows, turns, dialogs)
    (DIR / "summary.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    (DIR / "tables.md").write_text(f"## Сводка\n\n{table}\n\n## По сценариям\n\n{scenarios}\n\n## Все нарушения\n\n{failures}\n")
    print(table)
    print()
    print(scenarios)


main()
