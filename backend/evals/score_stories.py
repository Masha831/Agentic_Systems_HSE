"""Score reviewed predictions without an API key. See docs/experiments/stories/README.md."""
import argparse
import csv
import json
import re
from pathlib import Path

from .run_stories import digest, load_cases

KINDS = ("people", "places", "events", "links")
LEVELS = ("easy", "medium", "hard")
COUNTS = ("kept", "lost", "changed", "invented")
TOKEN = re.compile(r"\[\[(p|l):([^|\]]+)\|([^\]]+)\]\]")


def chapter_checks(case, row):
    """Separate formatting checks. A valid link needs both syntax and a known target."""
    known = {"p": {case["story"]["narratorId"]} |
                  {p["id"] for p in predictions(row["archivist"], "people")},
             "l": {p["id"] for p in predictions(row["archivist"], "places")}}
    blocks = row["editor"]["blocks"]
    text = " ".join(b.get("text", "") for b in blocks if b["t"] in ("p", "quote"))
    tags = re.findall(r"\[\[[^\]]*\]\]", text)
    invalid = [tag for tag in tags if not (m := TOKEN.fullmatch(tag)) or m[2] not in known[m[1]]]
    quotes = [TOKEN.sub(r"\3", b.get("text", "")) for b in blocks if b["t"] == "quote"]
    return dict(invalid_tokens=invalid, tokens=len(tags), quotes=len(quotes),
                exact_quotes=sum(bool(q) and q in case["answer"] for q in quotes))


def predictions(result, kind):
    return result.get("links", []) if kind == "links" else result.get("add", {}).get(kind, [])


def metrics(tp, fp, fn):
    def ratio(a, b):
        return a / b if b else None
    return dict(tp=tp, fp=fp, fn=fn, precision=ratio(tp, tp + fp),
                recall=ratio(tp, tp + fn), f1=ratio(2 * tp, 2 * tp + fp + fn))


def score_one(case, row, review):
    """Match prediction positions to 1-based gold positions. 0 = no match."""
    gold = case["gold"]
    result = {}
    for kind in KINDS:
        matches = review[kind]
        count = len(gold["archivist"][kind])
        found = predictions(row["archivist"], kind)
        if len(found) != len(matches) or any(type(i) is not int or not 0 <= i <= count for i in matches):
            raise ValueError(f"{case['id']}: check {kind} matches")
        tp = len(set(matches) - {0})
        result[kind] = metrics(tp, len(found) - tp, count - tp)
    facts = set(gold["editor"]["facts"])
    lost = review["lost"]
    changed = review["changed"]
    new = review["invented"]
    if (not isinstance(lost, list) or not isinstance(changed, dict) or not isinstance(new, list)
            or len(lost) != len(set(lost)) or set(lost) & set(changed)
            or (set(lost) | set(changed)) - facts
            or not all(isinstance(s, str) and s.strip() for s in [*changed.values(), *new])):
        raise ValueError(f"{case['id']}: check fact labels")
    result["editor"] = dict(kept=len(facts)-len(lost)-len(changed), lost=len(lost),
                            changed=len(changed), invented=len(new))
    return result


def summarize(rows):
    out = {}
    for label in (*KINDS, "micro"):
        kinds = KINDS if label == "micro" else [label]
        out[label] = metrics(*(sum(r[k][field] for k in kinds for r in rows)
                               for field in ("tp", "fp", "fn")))
    editor = {k: sum(r["editor"][k] for r in rows) for k in COUNTS}
    editor["total"] = editor["kept"] + editor["lost"] + editor["changed"]
    editor["retention"] = editor["kept"] / editor["total"]
    editor["complete"] = sum(not any(r["editor"][k] for k in ("lost", "changed", "invented"))
                             for r in rows)
    return dict(**out, editor=editor, stories=len(rows))


def score(cases, rows, audit):
    ids = {c["id"] for c in cases}
    runs = {r["id"]: r for r in rows}
    if (len(runs) != len(rows) or ids != set(runs) or ids != set(audit["reviews"])
            or audit["run_sha256"] != digest(rows)
            or any(r["meta"]["dataset"] != digest(cases) or r["meta"] != rows[0]["meta"]
                   or "editor" not in r for r in rows)):
        raise ValueError("Incomplete run, mixed models or review does not match data")
    details = {c["id"]: score_one(c, runs[c["id"]], audit["reviews"][c["id"]]) for c in cases}
    groups = {level: summarize([details[c["id"]] for c in cases if c["difficulty"] == level])
              for level in LEVELS}
    checks = {c["id"]: chapter_checks(c, runs[c["id"]]) for c in cases}
    formatting = dict(chapters_with_invalid_tokens=sum(bool(x["invalid_tokens"]) for x in checks.values()),
                      chapters_without_quotes=sum(not x["quotes"] for x in checks.values()),
                      invalid_tokens=sum(len(x["invalid_tokens"]) for x in checks.values()),
                      **{k: sum(x[k] for x in checks.values()) for k in ("tokens", "quotes", "exact_quotes")})
    return dict(all=summarize(list(details.values())), groups=groups, details=details,
                formatting=formatting, checks=checks)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--template", action="store_true", help="Create an empty review for a new run")
    args = parser.parse_args()
    folder, template = args.folder, args.template
    rows = [json.loads(line) for line in (folder / "run.jsonl").read_text(encoding="utf-8").splitlines()]
    review = folder / "review.json"
    cases = load_cases()
    if template:
        labels = {r["id"]: {**{k: [None] * len(predictions(r["archivist"], k)) for k in KINDS},
                            "lost": None, "changed": None, "invented": None, "note": ""}
                  for r in rows}
        with review.open("x", encoding="utf-8") as f:
            json.dump(dict(run_sha256=digest(rows), reviews=labels), f, ensure_ascii=False, indent=2)
        return
    results = score(cases, rows, json.loads(review.read_text(encoding="utf-8")))
    (folder / "summary.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf-8")
    with (folder / "stories.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["История", "Сложность", "TP", "FP", "FN", "Precision", "Recall", "F1",
                         "Сохранено", "Потеряно", "Искажено", "Добавлено"])
        for c in cases:
            r = summarize([results["details"][c["id"]]])
            writer.writerow([c["id"], c["difficulty"], *r["micro"].values(),
                             *(r["editor"][k] for k in COUNTS)])
    print(json.dumps(results["all"], indent=2))


if __name__ == "__main__":
    main()
