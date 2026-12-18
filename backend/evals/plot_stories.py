"""Build the three README charts from score_stories output, without API calls."""
import argparse
import json
from pathlib import Path

import matplotlib as mpl

mpl.use("Agg")
import matplotlib.pyplot as plt

from .score_stories import KINDS, LEVELS

COLORS = ("#257de0", "#f47230", "#00b894")


def chart(path, labels, series, xlabel="%", limit=100):
    fig, ax = plt.subplots(figsize=(9, 1.4 + len(labels) * (0.32 + 0.19 * len(series))), dpi=160)
    height = 0.76 / len(series)
    for i, (name, values) in enumerate(series.items()):
        offset = (i - (len(series) - 1) / 2) * height
        positions = [j + offset for j in range(len(labels))]
        bars = ax.barh(positions, values, height=height * 0.9, color=COLORS[i], label=name)
        ax.bar_label(bars, labels=[f"{v:g}".replace(".", ",") for v in values],
                     padding=4, fontsize=9, color="#191919")
    ax.set_yticks(range(len(labels)), labels, fontsize=10)
    ax.invert_yaxis()
    ax.set_xticks([limit * i / 5 for i in range(6)])
    ax.set_xlim(0, limit * 1.09)
    ax.set_xlabel(xlabel, fontsize=9, color="#666666")
    ax.tick_params(axis="x", labelsize=8, colors="#666666")
    ax.grid(axis="x", color="#e8e8e8", linewidth=0.8)
    ax.set_axisbelow(True)
    ax.spines[["top", "right", "left"]].set_visible(False)
    ax.spines["bottom"].set_color("#cccccc")
    if len(series) > 1:
        ax.legend(loc="lower center", bbox_to_anchor=(0.5, 1), ncol=len(series), frameon=False)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    folder = parser.parse_args().folder
    data = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    total, checks = data["all"], data["formatting"]
    chart(folder / "archivist.png", ["Люди", "Места", "События", "Связи"], {
        metric: [round(total[k][metric.lower()] * 100, 1) for k in KINDS]
        for metric in ("Precision", "Recall", "F1")
    }, "Значение метрики, %")

    n = total["stories"]
    chart(folder / "editor.png",
          ["Есть потеря, искажение или добавление", "Ошибка в ссылках", "Нет блока с цитатой"],
          {"Глав": [n - total["editor"]["complete"], checks["chapters_with_invalid_tokens"],
                    checks["chapters_without_quotes"]]}, f"Число глав из {n}", limit=n)

    groups = [data["groups"][level] for level in LEVELS]
    chart(folder / "difficulty.png", ["Простые", "Средние", "Сложные"], {
        "Архивист, micro-F1": [round(g["micro"]["f1"] * 100, 1) for g in groups],
        "Редактор, доля сохранённых фактов": [round(g["editor"]["retention"] * 100, 1) for g in groups],
    }, "Значение метрики, %")


if __name__ == "__main__":
    main()
