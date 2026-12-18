"""Оркестратор: порядок работы агентов. Зона Маши.

Ответ пользователя → (1) сохраняем оригинал Source → (2) Архивист обновляет людей/места/события
→ (3) Интервьюер выбирает следующий вопрос. Редактор — по кнопке «Собрать главу».
"""
from __future__ import annotations

import json
import re
import time
import uuid
from pathlib import Path
from typing import Optional

from . import config, llm, store, photo_analysis
from .agents.archivist import archivist
from .agents.editor import editor
from .agents.interviewer import interviewer
from .models import ArchivistResult, IntroResult, Question, Story, Image


def _story(sid: str) -> dict:
    s = store.get("story", sid)
    if not s:
        raise KeyError(sid)
    return Story.model_validate(s).model_dump()  # дозаполняет поля по умолчанию (interview и т.п.)


def _set_topic(s: dict, tid: Optional[str], status: str, title: str = "") -> None:
    if not tid:
        return
    for t in s["topics"]:
        if t["id"] == tid:
            if t["status"] != "declined":
                t["status"] = status
            return
    s["topics"].append({"id": tid, "title": title or "Тема", "status": status})


async def next_question(s: dict, event: str) -> dict:
    """Интервьюер → вопрос; план тем и continueNote сохраняются в историю."""
    await photo_analysis.prepare(s)
    ctx = store.story_context(s["id"]) | {"story": s, "event": event}
    res = await interviewer.run(ctx)
    s["topics"] = [t.model_dump() for t in res.topics]
    if res.continueNote:
        s["continueNote"] = res.continueNote
    q = res.question.model_dump()
    s["interview"]["question"] = q
    s["interview"]["asked"].append(q["text"])
    store.put("story", s["id"], s)
    return q


TEXTS = json.loads((Path(__file__).parent / "agents" / "prompts" / "texts.json").read_text())


async def create_story(data: dict) -> dict:
    sid = f"n{uuid.uuid4().hex[:8]}"
    s = Story(
        id=sid, type=data.get("type", "family"), title=data["title"], about=data.get("about", ""),
        narrator=data["narrator"], relation=data.get("relation", ""), cover=data.get("cover"),
    ).model_dump()
    if data.get("quick"):
        # Без анкеты. Рассказчик — подпись внутри истории, учётная запись не создаётся.
        s["quick"] = True
        if s["cover"]:
            await _photo_question(s, s["cover"])
        else:
            q = Question(text="Какое воспоминание вам хочется сохранить?",
                         topic="memory", topicTitle="Воспоминание").model_dump()
            s["interview"]["question"] = q
            s["interview"]["asked"].append(q["text"])
            _set_topic(s, "memory", "current", q["topicTitle"])
            store.put("story", sid, s)
        return store.get("story", sid)

    # Совместимость с клиентами, начинающими со знакомства.
    intro = TEXTS["intro"]
    q = Question(text=intro["text"], why=intro["why"], topic="intro", topicTitle=intro["topicTitle"]).model_dump()
    s["interview"]["question"] = q
    s["interview"]["asked"].append(q["text"])
    s["topics"] = [{"id": "intro", "title": intro["topicTitle"], "status": "current"}]
    store.put("story", sid, s)
    return store.get("story", sid)


async def _intro(s: dict, text: str) -> dict:
    """Ответ на знакомство: имя, обращение, род → история и карточка рассказчика."""
    try:
        r = IntroResult() if config.MOCK else await llm.structured(
            "Человек ответил на вопрос, как его зовут, как к нему обращаться и писать о нём «он» или «она». "
            "Извлеки name, address и gender (f/m). Род определяй по прямому ответу, по формам глаголов "
            "(«я родилась»), по имени. Если неясно — пустая строка. Ничего не выдумывай.",
            text, IntroResult, temperature=0)
    except Exception:
        r = IntroResult()
    if not r.name:  # запасной разбор без LLM
        m = re.search(r"(?:зовут|я\s*[-—]?)\s+([А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+)?)", text)
        r.name = m.group(1) if m else ""
    if not r.gender:
        low = text.lower()
        r.gender = "f" if re.search(r"[«\"']она[»\"']", low) else "m" if re.search(r"[«\"']он[»\"']", low) else ""
    s["narratorName"] = r.name
    s["narratorAddress"] = r.address or r.name
    s["narratorGender"] = r.gender
    # рассказчик — человек в архиве, чтобы Архивист связывал с ним родных
    pid = s.get("narratorId") or f"{s['id']}-narrator"
    store.put("person", pid, {"story": s["id"], "name": s["narrator"], "full": r.name or s["narrator"],
                              "role": {"f": "Рассказчица", "m": "Рассказчик"}.get(r.gender, "Рассказывает"),
                              "stem": [], "aka": [x for x in {r.name, r.address} if x and x != s["narrator"]],
                              "note": "", "links": [], "narrator": True})
    s["narratorId"] = pid
    return s


async def get_question(sid: str) -> dict:
    s = _story(sid)
    if s["interview"].get("question"):
        return s["interview"]["question"]
    return await next_question(s, TEXTS["events"]["return_after_break"])


async def _photo_question(s: dict, photo: dict) -> dict:
    s["interview"]["photo"] = photo
    analysis = await photo_analysis.analyze(photo)
    if analysis["status"] == "ready":
        return await next_question(s, "Пользователь начал историю с фото. "
                                   "Задай один вопрос, опираясь на конкретную видимую деталь current-фото; "
                                   "не угадывай личности и отношения. Тема вопроса — photo.")
    seed = json.loads(config.SEED_PATH.read_text())
    t = TEXTS["photo"]
    q = Question(text=seed["types"][s["type"]]["photoQuestion"], why=t["why"], topic="photo", topicTitle=t["topicTitle"]).model_dump()
    if s.get("quick"):
        q["text"] = "Какой момент запечатлён на этом снимке?"
        _set_topic(s, "photo", "current", q["topicTitle"])
    s["interview"]["question"] = q
    s["interview"]["asked"].append(q["text"])
    s["interview"]["photo"] = photo
    store.put("story", s["id"], s)
    return q


async def answer(sid: str, text: str, typed: bool = False, edited: bool = False, audio: Optional[str] = None,
                 dur: str = "0:00", photo: Optional[dict] = None, photo_provided: bool = False,
                 prompts: Optional[list[str]] = None) -> dict:
    s = _story(sid)
    q = s["interview"].get("question") or await get_question(sid)
    s = _story(sid)
    session = s["interview"]["session"]
    n = sum(1 for x in store.list_("source", sid).values() if x["session"] == session) + 1
    src_id = f"{sid}-{session}-{n}"
    is_intro = q.get("topic") == "intro"
    next_photo = (photo or s.get("cover")) if is_intro else None
    if is_intro:
        photo = None  # фото относится к следующему вопросу, не к знакомству
    else:
        pending_photo = s["interview"].pop("photo", None)
        if photo is None and not photo_provided:
            photo = pending_photo
    if photo:
        photo = Image.model_validate(photo).model_dump()

    # 1. оригинал сохраняется до любых агентов
    src = {"story": sid, "session": session, "n": n, "date": time.strftime("%d.%m"), "q": q["text"],
           "dur": dur, "text": text, "typed": typed, "edited": edited, "audio": audio, "photo": photo,
           "people": [], "places": [], "intro": is_intro}
    if prompts and not typed:
        src["prompts"] = list(dict.fromkeys(p for p in prompts if 0 < len(p) <= 160 and p.endswith("?")))
        s["interview"]["asked"].extend(src["prompts"])
    store.put("source", src_id, src)

    if s["quick"] and not s.get("narratorId"):
        pid = f"{sid}-narrator"
        s["narratorId"] = pid
        store.put("person", pid, {"story": sid, "name": s["narrator"], "full": s["narrator"],
                                  "role": "Рассказывает", "stem": [], "aka": [],
                                  "note": "", "links": [], "narrator": True})

    # 2. архивист (знакомство разбираем отдельно)
    if is_intro:
        s = await _intro(s, text)
    ctx = store.story_context(sid) | {"story": s, "question": q["text"], "answer": text}
    res = await archivist.run(ctx) if not is_intro else ArchivistResult()
    added = {"people": {}, "places": {}, "events": []}
    if s["quick"] and not s["chapters"] and n == 1:
        # До первой главы черновик легко узнать в оглавлении по началу рассказа.
        first = " ".join(text.split())
        s["title"] = first if len(first) <= 48 else first[:48].rsplit(" ", 1)[0].rstrip(".,!?") + "…"
    for p in res.add.people:
        obj = {"story": sid, "name": p.name, "full": p.name, "role": p.role, "stem": p.stem, "aka": [], "note": "", "links": []}
        store.put("person", p.id, obj)
        added["people"][p.id] = obj
    for p in res.add.places:
        obj = {"story": sid, "name": p.name, "role": p.role, "stem": p.stem, "note": ""}
        store.put("place", p.id, obj)
        added["places"][p.id] = obj
    for e in res.add.events:
        eid = e.id if not store.get("event", e.id) else f"{sid}-{e.id}-{uuid.uuid4().hex[:4]}"
        obj = e.model_dump() | {"id": eid, "story": sid, "src": [src_id]}
        store.put("event", eid, obj)
        added["events"].append(obj)
    for l in res.links:
        p = store.get("person", l.a)
        if p and not any(x["to"] == l.b and x["label"] == l.label for x in p["links"]):
            p["links"].append({"to": l.b, "label": l.label, "src": src_id})
            store.put("person", l.a, p)
    src["people"] = [i for i in dict.fromkeys(res.refs.people + [p.id for p in res.add.people])
                     if not (store.get("person", i) or {}).get("narrator")]
    src["places"] = list(dict.fromkeys(res.refs.places + [p.id for p in res.add.places]))
    store.put("source", src_id, src)
    for c in res.clarify:
        if not any(x["id"] == c.id for x in s["clarify"]):
            s["clarify"].append(c.model_dump() | {"src": src_id})

    # 3. интервьюер
    _set_topic(s, q.get("topic"), "done", q.get("topicTitle", ""))
    s["interview"]["turns"].append({"q": q["text"], "src": src_id, "topicTitle": q.get("topicTitle", "")})
    s["interview"]["question"] = None
    s["updated"] = "только что"
    store.put("story", sid, s)
    if next_photo:
        nq = await _photo_question(s, Image.model_validate(next_photo).model_dump())
    elif is_intro:
        nq = await next_question(s, TEXTS["events"]["first_question"])
    else:
        nq = await next_question(s, TEXTS["events"]["answered"].format(q=q["text"], a=text))
    # Новые связи добавлены после формирования added. Возвращаем актуальные карточки отдельно.
    updated = {pid: store.get("person", pid) for pid in {link.a for link in res.links}}
    if (is_intro or s["quick"]) and s.get("narratorId"):
        updated[s["narratorId"]] = store.get("person", s["narratorId"])
    return {"updatedPeople": updated, "sourceId": src_id, "source": src, "added": added, "question": nq, "story": store.get("story", sid)}


async def skip(sid: str, declined: bool) -> dict:
    s = _story(sid)
    q = s["interview"].get("question") or {}
    _set_topic(s, q.get("topic"), "declined" if declined else "later", q.get("topicTitle", ""))
    s["interview"]["turns"].append({"q": q.get("text", ""), "skipped": not declined, "declined": declined})
    s["interview"]["question"] = None
    store.put("story", sid, s)
    ev = TEXTS["events"]["declined" if declined else "skipped"]
    nq = await next_question(s, ev.format(q=q.get("text", "")))
    return {"question": nq, "story": store.get("story", sid)}


def resolve_clarify(sid: str, cid: str, value: str) -> dict:
    s = _story(sid)
    c = next((x for x in s["clarify"] if x["id"] == cid), None)
    if not c:
        raise KeyError(cid)
    if value not in {"yes", "no"}:
        raise ValueError("Уточните вариант ответа")
    if c.get("resolved"):
        if c["resolved"] != value:
            raise ValueError("Ответ уже сохранён. Обновите страницу")
        return {"story": s, "people": store.list_("person", sid), "places": store.list_("place", sid)}
    c["resolved"] = value
    ap = (c.get("apply") or {}).get(value) or {}
    if ap.get("role"):
        pid, role = ap["role"]
        p = store.get("person", pid)
        if p:
            store.put("person", pid, p | {"role": role})
    for a, b, label in ap.get("links", []):
        p = store.get("person", a)
        if p and store.get("person", b):
            p["links"].append({"to": b, "label": label, "src": c.get("src")})
            store.put("person", a, p)
    if ap.get("note"):
        pid, note = ap["note"]
        pl = store.get("place", pid)
        if pl:
            store.put("place", pid, pl | {"note": note})
    store.put("story", sid, s)
    return {"story": s, "people": store.list_("person", sid), "places": store.list_("place", sid)}


def _chapter_title(title: str, sources: dict, n: int) -> str:
    """Если редактор вернул название режима, берём короткую фразу самого рассказчика."""
    title = " ".join(title.split())
    generic = {"", "фото", "фотография", "воспоминание", "новое воспоминание", "история фотографии"}
    if title.casefold() not in generic and not re.fullmatch(r"глава \d+", title, flags=re.I):
        return title
    for source in sources.values():
        text = " ".join(source["text"].split())
        for phrase in re.split(r"[.!?…]+(?:\s+|$)", text):
            phrase = phrase.strip(" «»–—,")
            if len(phrase.split()) < 2:
                continue
            if len(phrase) <= 48:
                return phrase
            return phrase[:48].rsplit(" ", 1)[0].rstrip(".,!?") + "…"
    return f"Глава {n}"


async def assemble(sid: str, expected_session: int | None = None) -> dict:
    s = _story(sid)
    session = s["interview"]["session"]
    if expected_session is not None and expected_session != session:
        # Запоздалый повтор не должен закрыть следующий разговор или затереть редактуру.
        for cid in reversed(s["chapters"]):
            chapter = store.get("chapter", cid)
            if chapter and chapter["story"] == sid and chapter.get("session") == expected_session:
                return {"chapterId": cid, "chapter": chapter, "story": s}
        raise ValueError("Сессия изменилась. Откройте оглавление и проверьте главы.")
    srcs = {id: x for id, x in store.list_("source", sid).items() if x["session"] == session and not x.get("intro")}
    if not srcs:
        raise ValueError("Ответьте хотя бы на один вопрос по истории — тогда получится глава")
    ctx = store.story_context(sid) | {"story": s, "session_sources": srcs}
    res = await editor.run(ctx)
    k = len(s["chapters"]) + 1
    cid = f"{sid}-ch{k}"
    open_topic = next((t for t in s["topics"] if t["status"] in ("current", "later")), None)
    title = _chapter_title(res.title, srcs, k) if s["quick"] else res.title
    ch = {"story": sid, "session": session, "n": k, "title": title, "sources": list(srcs),
          "blocks": [b.model_dump(exclude_none=True) for b in res.blocks],
          "open": f"Тема «{open_topic['title']}» ещё не рассказана — агент спросит о ней в следующей сессии." if open_topic else None,
          "openTopic": open_topic["id"] if open_topic else None}
    if s["quick"] and k == 1 and title != "Глава 1":
        s["title"] = title
    s["chapters"].append(cid)
    s["sessions"].append({"n": session, "date": time.strftime("%d.%m"), "answers": len(srcs)})
    s["interview"] = {"session": session + 1, "question": None, "asked": [], "turns": []}
    s["updated"] = "только что"
    store.save_chapter(cid, ch, s)
    return {"chapterId": cid, "chapter": ch, "story": s}
