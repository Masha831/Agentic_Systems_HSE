"""Fixed numeric fields only, no passthrough targets, labels or PromQL."""

import json
import math
import statistics
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

zone = timezone(timedelta(hours=3))
window = 21600


def samples(metric, job, now):
    expr = metric + '{job="' + job + '"}[6h]'
    url = "http://prometheus:9090/api/v1/query?" + urllib.parse.urlencode(
        {"query": expr}
    )
    with urllib.request.urlopen(url, timeout=5) as res:
        result = json.load(res)["data"]["result"]
    if len(result) != 1:
        raise ValueError("Unexpected series count")
    return [
        (int(t), float(v))
        for t, v in result[0]["values"]
        if now - window <= t <= now + 2
        and math.isfinite(float(v))
        and 0 <= float(v) <= 60
    ]


def stamp(t):
    return datetime.fromtimestamp(t, zone).strftime("%d.%m, %H:%M")


def draw():
    now = int(time.time())
    rows = []
    for metric, job, label in [
        ("probe_success", "public-web", "Главная страница"),
        ("pomnu_public_ready", "public-health", "Проверка API"),
    ]:
        series = samples(metric, job, now)
        if not series:
            raise ValueError("No checks")
        rows.append((label, series))
    latency = samples("probe_duration_seconds", "public-web", now)
    ready = all(vals[-1][1] == 1 and now - vals[-1][0] < 155 for label, vals in rows)
    stale = any(now - vals[-1][0] >= 155 for label, vals in rows)
    summary = (
        "Нет свежих данных" if stale else "Сайт доступен" if ready else "Есть сбой"
    )
    color = "#287552" if ready else "#ad5027"
    last = min(vals[-1][0] for label, vals in rows)
    first = max(vals[0][0] for label, vals in rows)
    bars = ""
    steps = min(60, max(1, 1 + (now - first) // 60))
    length = max(60, (now - first + steps - 1) // steps)
    for label, vals in rows:
        total = len(vals)
        good = sum(v == 1 for _, v in vals)
        bars += f'<section><h2>{label}<span>{good} из {total} успешно</span></h2><div class="bars">'
        for i in range(steps - 1, -1, -1):
            end = now - i * length
            hits = [v for t, v in vals if end - length < t <= end]
            kind = "na" if not hits else "ok" if all(v == 1 for v in hits) else "bad"
            bars += f'<i class="{kind}"></i>'
        bars += "</div></section>"
    response = (
        f"{statistics.median([v for t, v in latency]):.2f}".replace(".", ",") + " с"
        if latency
        else "—"
    )
    html = f"""<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="60"><title>Помню · Доступность</title>
    <style>body{{background:#f7f5ef;color:#242e2a;font:16px/1.48 system-ui;margin:0}}main{{max-width:720px;margin:0 auto;padding:clamp(22px,6vw,68px) 20px}}header,footer,h2,.axis{{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}}header{{padding-bottom:20px;border-bottom:1px solid #cdcfc8}}b,h1{{font-family:Georgia,serif}}b{{font-size:29px}}small,span,.axis,footer{{font-size:14px;font-weight:400;color:#536159}}h1{{color:{color};font-weight:500;letter-spacing:-.035em;font-size:clamp(31px,6vw,51px);margin:30px 0 4px}}p{{margin:0 0 30px}}article{{background:#fff;border:1px solid #dddcd4;border-radius:20px;padding:clamp(14px,4vw,28px)}}h2{{font-size:16px;margin:0 0 12px}}.bars{{display:flex;gap:3px;height:36px}}i{{flex:1;min-width:0;border-radius:3px;background:#dbdfd9}}.ok{{background:#418766}}.bad{{background:#b74a28}}section+section{{margin-top:26px}}.axis{{margin:12px 0 20px}}footer{{margin-top:24px}}a{{font-weight:600;color:#255942}}.note{{display:block;margin-top:20px}}</style>
    <main><header><b>Помню</b><small>Доступность демоверсии · МСК</small></header><h1>{summary}</h1><p>Последняя проверка: {stamp(last)} · Обновление каждую минуту</p><article>{bars}<div class="axis"><span>{stamp(first)}</span><span>{stamp(last)}</span></div>Медиана времени ответа главной: <strong>{response}</strong><small class="note">Зелёный — успешно, оранжевый — сбой, серый — нет замера. Показаны доступные пробы за последние 6 часов.</small></article>
    <footer><a href="https://pomnu.teleport.arklual.dev/" rel="noreferrer">Открыть «Помню» →</a><span>Внешняя проверка по HTTPS</span></footer><small class="note">Проверяем загрузку страницы и готовность API. Проверка не вызывает нейросети и не читает семейные истории.</small></main></html>"""
    temp = Path("/export/next")
    temp.write_text(html)
    temp.replace("/export/index.html")


if __name__ == "__main__":
    while True:
        try:
            draw()
        except (OSError, ValueError, KeyError, TypeError, IndexError) as e:
            print(type(e).__name__, flush=True)
        time.sleep(60)
