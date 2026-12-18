"""Хранилище: SQLite, одна таблица документов (kind, id, story, data JSON).

Зона Максима: можно нормализовать в таблицы, но интерфейс (get/put/list/delete/state)
должны сохраниться — на нём сидят агенты и API.
"""
from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Optional

from . import config

KINDS = ("story", "person", "place", "event", "source", "chapter", "discovery")

_lock = threading.Lock()


def _open(path):
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS docs (kind TEXT, id TEXT, story TEXT, data TEXT, "
        "seq INTEGER PRIMARY KEY AUTOINCREMENT, UNIQUE(kind, id))"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS print_orders (id TEXT PRIMARY KEY, story TEXT NOT NULL, "
        "cover TEXT, copies INTEGER, revision TEXT, created TEXT, pdf BLOB NOT NULL, "
        "UNIQUE(story, cover, copies, revision))"
    )
    return conn


_connection = ContextVar("book_connection", default=_open(config.DB_PATH))
_media = ContextVar("book_media", default=config.MEDIA_DIR)


def media_dir():
    return _media.get()


@contextmanager
def archive(space: str, seed=False):
    if space == "legacy":
        yield
        return
    from .accounts import BOOKS
    folder = BOOKS / space
    media = folder / "media"
    media.mkdir(parents=True, exist_ok=True)
    db = _open(folder / "book.sqlite3")
    conn_token = _connection.set(db)
    media_token = _media.set(media)
    try:
        if seed:
            seed_if_empty()
        yield
    finally:
        _media.reset(media_token)
        _connection.reset(conn_token)
        db.close()


def get(kind: str, id: str) -> Optional[dict]:
    row = _connection.get().execute("SELECT data FROM docs WHERE kind=? AND id=?", (kind, id)).fetchone()
    return json.loads(row[0]) if row else None


def replace_item(kind: str, id: str, field: str, index: Optional[int], previous: Any, new: Any) -> bool:
    """Сравниваем только редактируемый элемент. Правки соседних абзацев сохраняются."""
    with _lock:
        obj = get(kind, id)
        if obj is None:
            raise KeyError(id)
        if index is None:
            items, key = obj, field
        else:
            items, key = obj.get(field, []), index
            if not 0 <= index < len(items):
                return False
        if items[key] == new:  # повтор после обрыва связи
            return True
        if items[key] != previous:
            return False
        items[key] = new
        with _connection.get():
            _connection.get().execute("UPDATE docs SET data=? WHERE kind=? AND id=?",
                          (json.dumps(obj, ensure_ascii=False), kind, id))
        return True


def put(kind: str, id: str, data: dict, story: Optional[str] = None) -> dict:
    story = story or data.get("story") or (id if kind == "story" else None)
    with _lock:
        _connection.get().execute(
            "INSERT INTO docs (kind, id, story, data) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(kind, id) DO UPDATE SET story=excluded.story, data=excluded.data",
            (kind, id, story, json.dumps(data, ensure_ascii=False)),
        )
        _connection.get().commit()
    return data


def save_chapter(cid: str, chapter: dict, story: dict) -> None:
    """Вставка главы и закрытие сессии должны фиксироваться вместе."""
    sid = story["id"]
    with _lock, _connection.get():
        _connection.get().execute("INSERT INTO docs (kind,id,story,data) VALUES ('chapter',?,?,?)",
                      (cid, sid, json.dumps(chapter, ensure_ascii=False)))
        updated = _connection.get().execute("UPDATE docs SET data=? WHERE kind='story' AND id=?",
                                (json.dumps(story, ensure_ascii=False), sid))
        if not updated.rowcount:
            raise KeyError(sid)


def register_discovery(key: str, data: dict) -> dict:
    """При повторной регистрации возвращаем исходную запись без перезаписи."""
    with _lock, _connection.get():
        _connection.get().execute(
            "INSERT INTO docs (kind, id, story, data) VALUES ('discovery', ?, ?, ?) "
            "ON CONFLICT(kind, id) DO NOTHING",
            (key, data["story"], json.dumps(data, ensure_ascii=False)),
        )
        return get("discovery", key)


def list_(kind: str, story: Optional[str] = None) -> dict[str, dict]:
    if story is None:
        rows = _connection.get().execute("SELECT id, data FROM docs WHERE kind=? ORDER BY seq", (kind,))
    else:
        rows = _connection.get().execute("SELECT id, data FROM docs WHERE kind=? AND story=? ORDER BY seq", (kind, story))
    return {id: json.loads(d) for id, d in rows.fetchall()}


def delete(kind: str, id: str) -> None:
    with _lock:
        _connection.get().execute("DELETE FROM docs WHERE kind=? AND id=?", (kind, id))
        _connection.get().commit()


def delete_story(story: str) -> None:
    with _lock:
        _connection.get().execute("DELETE FROM docs WHERE story=?", (story,))
        _connection.get().execute("DELETE FROM print_orders WHERE story=?", (story,))
        _connection.get().commit()


def seed_if_empty() -> None:
    if _connection.get().execute("SELECT 1 FROM docs LIMIT 1").fetchone():
        return
    d = json.loads(config.SEED_PATH.read_text())
    for s in d["stories"]:
        s.setdefault("interview", {"session": len(s["sessions"]) + 1, "question": None, "asked": [], "turns": []})
        put("story", s["id"], s)
    for id, p in d["people"].items():
        put("person", id, p)
    for id, p in d["places"].items():
        put("place", id, p)
    for e in d["events"]:
        put("event", e["id"], e)
    for id, x in d["sources"].items():
        put("source", id, x)
    for id, c in d["chapters"].items():
        put("chapter", id, c)


def story_context(story: str) -> dict[str, Any]:
    """Всё, что известно об истории, — контекст для агентов."""
    return {
        "story": get("story", story),
        "people": list_("person", story),
        "places": list_("place", story),
        "events": list(list_("event", story).values()),
        "sources": list_("source", story),
        "chapters": list_("chapter", story),
    }


def state() -> dict[str, Any]:
    """Полное состояние в формате window.POMNU (frontend/assets/data.js)."""
    d = json.loads(config.SEED_PATH.read_text())
    stories = list(list_("story").values())
    stories.reverse()  # новые сверху
    return {
        "discoveries": list_("discovery"),
        "user": d["user"],
        "types": d["types"],
        "stories": stories,
        "people": list_("person"),
        "places": list_("place"),
        "events": list(list_("event").values()),
        "sources": list_("source"),
        "chapters": list_("chapter"),
    }


def print_orders(sid: str) -> list[dict]:
    rows = _connection.get().execute(
        "SELECT id, cover, copies, created FROM print_orders WHERE story=? ORDER BY rowid DESC", (sid,))
    return [dict(id=i, cover=c, copies=n, created=t) for i, c, n, t in rows]


def save_print_order(order: dict, pdf: bytes, story: dict, chapters: list[dict]) -> dict | None:
    # Deleting the story also deletes its immutable print snapshots. Never revive one.
    db = _connection.get()
    with _lock, db:
        current = get('story', order['story'])
        if not current:
            raise KeyError(order['story'])
        # Rendering can be slow. Recheck the source while holding the same writer
        # lock as chapter edits, without blocking writers during PDF generation.
        if current['title'] != story['title'] or current['chapters'] != story['chapters']:
            return None
        saved = list_('chapter', order['story'])
        if chapters != [saved.get(cid) for cid in current['chapters']]:
            return None
        db.execute("INSERT INTO print_orders(id,story,cover,copies,revision,created,pdf) "
                   "VALUES (:id,:story,:cover,:copies,:revision,:created,:pdf) "
                   "ON CONFLICT(story,cover,copies,revision) DO NOTHING", order | {'pdf': pdf})
        row = db.execute("SELECT id, created FROM print_orders WHERE story=:story AND cover=:cover "
                         "AND copies=:copies AND revision=:revision", order).fetchone()
        return dict(id=row[0], created=row[1], cover=order['cover'], copies=order['copies'])


def print_file(sid: str, order_id: str) -> bytes | None:
    row = _connection.get().execute("SELECT pdf FROM print_orders WHERE story=? AND id=?", (sid, order_id)).fetchone()
    return row[0] if row else None
