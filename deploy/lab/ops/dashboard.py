import json
from pathlib import Path

source = {"type": "prometheus", "uid": "pomnu"}
panels = []


def panel(
    title,
    x,
    y,
    w,
    h,
    expr=None,
    unit="short",
    *,
    fmt="",
    colors=None,
    names=None,
    kind="stat",
    desc="",
    decimals=None,
    blank="нет данных",
):
    p = {
        "id": len(panels) + 1,
        "title": title,
        "type": kind,
        "gridPos": {"x": x, "y": y, "w": w, "h": h},
        "description": desc,
    }
    panels.append(p)
    if kind == "row":
        p.update(collapsed=False, panels=[])
        return
    p["datasource"] = source
    queries = [(expr, fmt)] if isinstance(expr, str) else expr
    p["targets"] = [
        {
            "refId": chr(65 + i),
            "expr": e,
            "legendFormat": n,
            "datasource": source,
            "editorMode": "code",
            "instant": kind == "stat",
            "range": kind != "stat",
        }
        for i, (e, n) in enumerate(queries)
    ]
    cfg = {
        "unit": unit,
        "noValue": blank,
        "color": {"mode": "thresholds" if colors else "palette-classic"},
        "thresholds": {
            "mode": "absolute",
            "steps": [
                {"value": v, "color": c} for v, c in (colors or [(None, "blue")])
            ],
        },
    }
    if decimals is not None:
        cfg["decimals"] = decimals
    if names:
        cfg["mappings"] = [
            {
                "type": "value",
                "options": {
                    str(i): {"text": n, "index": i} for i, n in enumerate(names)
                },
            }
        ]
    if kind == "stat":
        p["options"] = {
            "reduceOptions": {"calcs": ["lastNotNull"], "values": False, "fields": ""},
            "orientation": "auto",
            "textMode": "name"
            if fmt == "{{version}}"
            else ("value_and_name" if fmt else "value"),
            "colorMode": "value",
            "graphMode": "none",
            "justifyMode": "center",
            "wideLayout": False,
        }
    else:
        cfg["custom"] = {
            "drawStyle": "line",
            "lineWidth": 2,
            "fillOpacity": 12,
            "gradientMode": "opacity",
            "spanNulls": False,
            "showPoints": "auto",
            "axisSoftMin": 0,
        }
        p["options"] = {
            "legend": {
                "displayMode": "list",
                "placement": "bottom",
                "showLegend": True,
            },
            "tooltip": {"mode": "multi", "sort": "desc"},
        }
    p["fieldConfig"] = {"defaults": cfg, "overrides": []}


def row(title, y):
    panel(title, 0, y, 24, 1, kind="row")


up = [(None, "red"), (1, "green")]
down = [(None, "green"), (1, "red")]
info = [(None, "blue")]
row(
    "01  /  Сайт для защиты     ·     pomnu.teleport.arklual.dev     ·     проверка каждую минуту",
    0,
)
panel(
    "Главная · HTTPS",
    0,
    1,
    4,
    4,
    'probe_success{job="public-web"} * on(job) up{job="public-web"}',
    colors=up,
    names=["Недоступна", "Доступна"],
    desc="Проверка без авторизации: TLS, HTTP 200, заголовок и подключение app.js в HTML.",
)
panel(
    "API · готовность",
    4,
    1,
    4,
    4,
    'pomnu_public_ready * on(job) up{job="public-health"}',
    colors=up,
    names=["Ошибка", "Готов"],
)
panel("Версия сайта", 8, 1, 4, 4, "pomnu_public_info", fmt="{{version}}", colors=info)
panel(
    "Режим LLM",
    12,
    1,
    4,
    4,
    "pomnu_public_mock",
    colors=down,
    names=["Без MOCK", "Заглушка"],
    desc="Проверена конфигурация, а не фактический ответ модели.",
)
panel(
    "Распознавание",
    16,
    1,
    4,
    4,
    "pomnu_public_stt_mock",
    colors=down,
    names=["Без MOCK", "Заглушка"],
)
panel(
    "Подмены LLM",
    20,
    1,
    4,
    4,
    "pomnu_public_fallbacks_total",
    colors=[(None, "green"), (1, "orange")],
    desc="Счётчик с момента последнего запуска приложения, сбрасывается при перезапуске.",
)
panel(
    "Доступность за выбранное время · только собранные пробы",
    0,
    5,
    6,
    7,
    '100 * avg_over_time(probe_success{job="public-web"}[$__range])',
    "percent",
    colors=[(None, "red"), (98, "orange"), (99.9, "green")],
    decimals=2,
    desc="Не учитывает время без мониторинга.",
)
panel(
    "Время ответа с внешнего стенда",
    6,
    5,
    12,
    7,
    [
        ('probe_duration_seconds{job="public-web"}', "Главная"),
        ("pomnu_public_probe_seconds", "API"),
    ],
    "s",
    kind="timeseries",
)
panel(
    "Сертификат · осталось",
    18,
    5,
    6,
    7,
    "(probe_ssl_earliest_cert_expiry - time()) / 86400",
    "d",
    colors=[(None, "red"), (7, "orange"), (14, "green")],
    decimals=1,
)
row("02  /  Резервный стенд     ·     синтетические тесты, MOCK = 1, без расходов", 12)
panel(
    "Сбор метрик",
    0,
    13,
    4,
    4,
    'up{job="lab-app"}',
    colors=up,
    names=["Нет связи", "Есть связь"],
)
panel(
    "Версия стенда",
    4,
    13,
    4,
    4,
    'pomnu_build_info{mode="mock"}',
    fmt="{{version}}",
    colors=info,
)
panel(
    "Последний релиз",
    8,
    13,
    4,
    4,
    "pomnu_lab_release_success",
    colors=up,
    names=["Не прошёл", "Проверен"],
)
panel(
    "Возраст копии",
    12,
    13,
    6,
    4,
    "time() - (pomnu_lab_backup_timestamp_seconds > 0)",
    "s",
    colors=[(None, "green"), (86400, "orange"), (93600, "red")],
    blank="не создана",
)
panel(
    "Проверка восстановления",
    18,
    13,
    6,
    4,
    "time() - (pomnu_lab_restore_test_timestamp_seconds > 0)",
    "s",
    colors=info,
    blank="не проверено",
)
panel(
    "Вызовы агентов · с запуска",
    0,
    17,
    12,
    6,
    'sum by(agent) (pomnu_agent_runs_total{mode="mock"})',
    fmt="{{agent}}",
)
panel(
    "Среднее время агента · MOCK",
    12,
    17,
    12,
    6,
    'pomnu_agent_seconds_sum{mode="mock"} / pomnu_agent_seconds_count{mode="mock"}',
    "s",
    fmt="{{agent}}",
    desc="Не скорость платной модели: только внутренняя обработка в тестах.",
)
panel(
    "API · время ответа в течение 5 минут",
    0,
    23,
    12,
    7,
    [
        (
            f'histogram_quantile({q}, sum by(le) (rate(pomnu_http_seconds_bucket{{category="api"}}[5m])))',
            label,
        )
        for q, label in [(0.5, "p50"), (0.95, "p95")]
    ],
    "s",
    kind="timeseries",
)
panel(
    "HTTP · запросы в секунду",
    12,
    23,
    12,
    7,
    "sum by(status) (rate(pomnu_http_requests_total[5m]))",
    "reqps",
    fmt="{{status}}",
    kind="timeseries",
)
panel(
    "Ошибки агентов · с запуска",
    0,
    30,
    8,
    4,
    'sum(pomnu_agent_runs_total{outcome="error"}) or (0 * sum(pomnu_agent_runs_total))',
    colors=down,
)
panel(
    "Токены · только при отчёте провайдера",
    8,
    30,
    8,
    4,
    "sum by(direction) (pomnu_llm_tokens_total)",
    fmt="{{direction}}",
    blank="нет вызовов LLM",
)
panel(
    "Речь · среднее время операции",
    16,
    30,
    8,
    4,
    "pomnu_voice_seconds_sum / pomnu_voice_seconds_count",
    "s",
    fmt="{{operation}} · {{outcome}}",
    blank="нет операций",
)
d = {
    "title": "Помню  /  Доступность и агенты",
    "uid": "pomnu",
    "version": 1,
    "schemaVersion": 40,
    "timezone": "Europe/Moscow",
    "editable": False,
    "refresh": "30s",
    "time": {"from": "now-1h", "to": "now"},
    "tags": ["pomnu"],
    "panels": panels,
    "links": [
        {
            "type": "link",
            "title": "Сайт для защиты",
            "url": "https://pomnu.teleport.arklual.dev/",
            "targetBlank": True,
        }
    ],
}
Path(".runtime/dashboards/overview.json").write_text(
    json.dumps(d, ensure_ascii=False, indent=2)
)
