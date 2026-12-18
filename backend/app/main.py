"""HTTP API «Помню». Контракт описан в docs/contract.md.

Запуск: uvicorn backend.app.main:app --reload  (из корня репозитория)
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import re
import uuid
from pathlib import Path
from typing import Optional

from fastapi import Request, FastAPI, File, Form, HTTPException, UploadFile, Header, WebSocket
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, orchestrator, speech, store, answer_delivery, speech_stream, photo_analysis
from . import live_cues, accounts
from .archive_scope import ArchiveScope
from .agents import base as agents_base
from .discoveries import router as discoveries_router
from .print_orders import router as print_router

logging.basicConfig(level=logging.INFO)
app = FastAPI(title="Помню API")
store.seed_if_empty()
app.add_middleware(ArchiveScope)
app.include_router(accounts.router)
app.include_router(discoveries_router)
app.include_router(print_router)


class CreateStory(BaseModel):
    quick: bool = False
    type: str = "family"
    title: str
    about: str = ""
    narrator: str
    relation: str = ""
    cover: Optional[dict] = None  # {src,w,h,alt} из /api/uploads


class Answer(BaseModel):
    session: int | None = Field(None, ge=1)
    prompts: list[str] = Field(default_factory=list, max_length=32)
    text: str
    typed: bool = False
    edited: bool = False
    audio: Optional[str] = None   # url из /transcribe
    dur: str = "0:00"
    photo: Optional[dict] = None


class Narration(BaseModel):
    text: str


class Skip(BaseModel):
    declined: bool = False


class Clarify(BaseModel):
    value: str  # "yes" | "no"


def _404(fn):
    async def wrap(*a, **kw):
        try:
            r = fn(*a, **kw)
            return await r if hasattr(r, "__await__") else r
        except KeyError as e:
            raise HTTPException(404, f"Не найдено: {e}")
        except ValueError as e:
            raise HTTPException(400, str(e))
    return wrap


@app.get("/api/health")
def health():
    # live_stt: живая расшифровка идёт только через Yandex SpeechKit v3 (speech_stream.handle).
    live_stt = bool(config.YANDEX_API_KEY) and not config.MOCK
    return {"ok": True, "version": os.getenv("GIT_SHA", "dev"), "mock": config.MOCK, "provider": config.LLM_PROVIDER,
            "model": config.LLM_MODEL, "stt": config.STT_PROVIDER, "tts": config.TTS_PROVIDER, "live_stt": live_stt,
            "stt_mock": config.STT_MOCK, "tts_available": not config.TTS_MOCK and
            (config.TTS_PROVIDER != "elevenlabs" or bool(config.ELEVENLABS_VOICE_ID)),
            "fallbacks": agents_base.FALLBACKS}


@app.get("/api/state")
def state(request: Request):
    """Всё состояние в формате window.POMNU — фронт подменяет им data.js."""
    return store.state() | {"user": accounts.profile(request.state.account)}


@app.post("/api/stories")
async def create_story(body: CreateStory):
    return await orchestrator.create_story(body.model_dump())


@app.delete("/api/stories/{sid}")
def delete_story(sid: str):
    store.delete_story(sid)
    return {"ok": True}


@app.get("/api/stories/{sid}/question")
async def question(sid: str):
    async with answer_delivery.story_lock(sid):
        return await _404(orchestrator.get_question)(sid)


@app.websocket("/api/stories/{sid}/transcribe/live")
async def live_transcribe(ws: WebSocket, sid: str):
    await speech_stream.handle(ws, sid)


@app.post("/api/stories/{sid}/cue")
async def cue(sid: str, body: live_cues.CueRequest):
    return await _404(live_cues.preview)(sid, body)


@app.post("/api/stories/{sid}/transcribe")
async def transcribe(sid: str, audio: UploadFile = File(...)):
    """Аудио ответа → файл сохраняется ДО распознавания, затем STT-провайдер (ElevenLabs/SpeechKit). Ошибка распознавания не теряет запись."""
    if not store.get("story", sid):
        raise HTTPException(404, "История не найдена")
    ext = Path(audio.filename or "a.webm").suffix.lower()
    if ext not in {".webm", ".ogg", ".wav", ".mp3", ".m4a", ".mp4"}:
        raise HTTPException(400, "Неподдерживаемый формат аудио")
    name = f"{uuid.uuid4().hex}{ext}"
    path = store.media_dir() / name
    size = 0
    with path.open("wb") as output:
        while chunk := await audio.read(1024 * 1024):
            size += len(chunk)
            if size > 25 * 1024 * 1024:
                output.close(); path.unlink(missing_ok=True)
                raise HTTPException(413, "Аудио должно быть меньше 25 МБ")
            output.write(chunk)
    if not size:
        path.unlink(missing_ok=True)
        raise HTTPException(400, "Аудиофайл пуст")
    url = f"/media/{name}"
    store.put("audio", name, {"story": sid, "url": url})
    return await _transcribe_saved(path, url)


async def _transcribe_saved(path: Path, url: str):
    detail = {"audio": url}
    try:
        dur = await asyncio.to_thread(speech.audio_duration, path)
        if dur > 301:
            raise ValueError("Один ответ должен быть не длиннее пяти минут")
        if dur <= 0:
            raise ValueError("Не удалось прочитать аудио. Проверьте файл и наличие ffmpeg/ffprobe на сервере")
        seconds = max(1, round(dur))
        # A playable recording can still be transcribed by hand during a provider outage.
        detail["dur"] = f"{seconds // 60}:{seconds % 60:02d}"
        return {**detail, "text": await speech.transcribe(path)}
    except Exception as e:
        message = str(e) if isinstance(e, (ValueError, RuntimeError)) else "Сервис распознавания недоступен. Попробуйте повторить."
        raise HTTPException(502, detail={**detail, "message": message})


@app.post("/api/stories/{sid}/transcribe/retry")
async def transcribe_retry(sid: str, audio: str = Form(...)):
    name = Path(audio).name
    meta = store.get("audio", name)
    if not meta or meta.get("story") != sid or audio != meta.get("url"):
        raise HTTPException(404, "Запись этой истории не найдена")
    path = store.media_dir() / name
    if not path.exists():
        raise HTTPException(404, "Запись не найдена")
    return await _transcribe_saved(path, audio)


@app.post("/api/stories/{sid}/answers")
async def answer(sid: str, body: Answer, idempotency_key: str | None = Header(default=None)):
    """Сохранить ответ → Архивист → Интервьюер. Возвращает новый Source, добавленное и следующий вопрос."""
    if not body.text.strip():
        raise HTTPException(400, "Ответ не может быть пустым")
    payload = body.model_dump(exclude={"session"}) | {"photo_provided": "photo" in body.model_fields_set}
    if not body.prompts:
        payload.pop("prompts")
    if idempotency_key:
        return await answer_delivery.deliver(sid, payload, idempotency_key, body.session)
    async with answer_delivery.story_lock(sid):
        answer_delivery.check_session(sid, body.session)
        return await _404(orchestrator.answer)(sid, **payload)


@app.post("/api/stories/{sid}/skip")
async def skip(sid: str, body: Skip):
    return await _404(orchestrator.skip)(sid, body.declined)


@app.post("/api/stories/{sid}/clarify/{cid}")
async def clarify(sid: str, cid: str, body: Clarify):
    return await _404(orchestrator.resolve_clarify)(sid, cid, body.value)


@app.post("/api/stories/{sid}/chapters")
async def assemble(sid: str, session: int | None = None):
    """Редактор собирает главу из ответов текущей сессии; сессия закрывается."""
    async with answer_delivery.story_lock(sid):
        return await _404(orchestrator.assemble)(sid, session)


@app.get("/api/stories/{sid}/trace")
def trace(sid: str):
    """Журнал запусков агентов по истории — для демо и отладки промптов."""
    return list(store.list_("trace", sid).values())


KIND = {"people": "person", "places": "place", "chapters": "chapter", "sources": "source", "events": "event", "stories": "story"}


@app.patch("/api/{coll}/{id}")
def patch(coll: str, id: str, body: dict):
    """Ручные правки пользователя: имя/роль человека, абзац главы, расшифровка и т.п."""
    kind = KIND.get(coll)
    obj = kind and store.get(kind, id)
    if not obj:
        raise HTTPException(404, "Не найдено")
    return store.put(kind, id, obj | body)


class ItemEdit(BaseModel):
    previous: dict
    value: str = Field(min_length=1, max_length=50000)


def _save_item(kind: str, id: str, field: str, index: Optional[int], previous, new):
    try:
        if not store.replace_item(kind, id, field, index, previous, new):
            raise HTTPException(409, "Здесь уже есть другая правка. Скопируйте свой текст и обновите страницу.")
    except KeyError:
        raise HTTPException(404, "Запись не найдена") from None
    return new


class TitleEdit(BaseModel):
    previous: str
    value: str = Field(min_length=1, max_length=100)


@app.patch("/api/chapters/{id}/title")
def edit_title(id: str, body: TitleEdit):
    title = " ".join(body.value.split())
    if not title:
        raise HTTPException(400, "Введите название главы")
    return {"title": _save_item("chapter", id, "title", None, body.previous, title)}


@app.patch("/api/people/{id}/links/{index}")
def edit_link(id: str, index: int, body: ItemEdit):
    value = body.value.strip()
    if not value or len(value) > 250:
        raise HTTPException(400, "Укажите связь длиной до 250 символов")
    return _save_item("person", id, "links", index, body.previous,
                      body.previous | {"label": value, "edited": True})


@app.patch("/api/chapters/{id}/blocks/{index}")
def edit_block(id: str, index: int, body: ItemEdit):
    old, value = body.previous, body.value.strip()
    if old.get("t") == "p" and value:
        new = old | {"text": value, "edited": True}
    elif old.get("t") == "slot" and re.fullmatch(r"/media/[0-9a-f]{32}\.(jpg|png|webp)", value):
        # Снимок для готовой главы загружается без анализа внешней моделью.
        from PIL import Image
        name = value.rsplit("/", 1)[1]
        upload = store.get("gallery_image", name)
        chapter = store.get("chapter", id)
        path = store.media_dir() / name
        if not chapter or not upload or upload["story"] != chapter["story"] or path.is_symlink() or not path.is_file():
            raise HTTPException(400, "Выберите фото для этой истории")
        with Image.open(path) as image:
            w, h = image.size
            if image.getexif().get(274) in (5, 6, 7, 8):
                w, h = h, w
        new = old | {"t": "fig", "img": {"src": value, "w": w, "h": h, "alt": old.get("caption", "")},
                     "credit": "Загружено вами"}
    else:
        raise HTTPException(400, "Можно менять только текст абзаца или добавлять снимок в место для фото")
    return _save_item("chapter", id, "blocks", index, old, new)


def _photo_size(data: bytes) -> tuple[int, int, str]:
    from io import BytesIO
    from PIL import Image, UnidentifiedImageError
    try:
        with Image.open(BytesIO(data)) as img:
            if img.format not in {"JPEG", "PNG", "WEBP"}:
                raise ValueError("format")
            w, h = img.size
            if w * h > 40_000_000:
                raise ValueError("size")
            ext = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[img.format]
            img.verify()
        # Проверяем декодирование до записи на диск. Оригинал сохраняется без перекодирования.
        with Image.open(BytesIO(data)) as image:
            if image.getexif().get(274) in (5, 6, 7, 8):
                w, h = h, w
            image.load()
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(400, "Нужно корректное изображение JPEG, PNG или WebP до 40 мегапикселей")
    return w, h, ext


def _save_image(data: bytes, ext: str, kind: str, story: str | None) -> str:
    # Не связываем разные истории и снимки для ручной разметки с интервью.
    if story:
        digest = hashlib.sha256(data).hexdigest()
        for candidate, meta in store.list_(kind, story).items():
            if meta.get("sha256") != digest or not re.fullmatch(r"[a-f0-9]{32}\.(jpg|png|webp)", candidate):
                continue
            path = store.media_dir() / candidate
            if path.is_file() and not path.is_symlink() and path.read_bytes() == data:
                return candidate
    name = f"{uuid.uuid4().hex}{ext}"
    (store.media_dir() / name).write_bytes(data)
    if story:
        store.put(kind, name, {"story": story, "sha256": digest})
    return name


@app.post("/api/uploads")
async def upload(file: UploadFile = File(...), gallery_story: str | None = Form(None),
                 interview_story: str | None = Form(None)):
    if gallery_story is not None and interview_story is not None:
        raise HTTPException(400, "Выберите альбом или интервью")
    story = gallery_story if gallery_story is not None else interview_story
    if story is not None and not store.get("story", story):
        raise HTTPException(404, "История не найдена")
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "Фото должно быть меньше 10 МБ")
    w, h, ext = await asyncio.to_thread(_photo_size, data)
    kind = "gallery_image" if gallery_story else "interview_image"
    name = _save_image(data, ext, kind, story)
    photo = {"src": f"/media/{name}", "w": w, "h": h, "alt": ""}
    if gallery_story:
        return photo
    return photo | {"analysis": await photo_analysis.analyze(photo)}


@app.post("/api/tts")
async def narrate(body: Narration):
    """Для интерфейса передаём слова из архива в теле запроса, чтобы они не попадали в URL."""
    return await tts(body.text)


@app.get("/api/tts")
async def tts(text: str):
    try:
        return Response(await speech.synthesize(text), media_type="audio/mpeg", headers={"Cache-Control": "no-store"})
    except Exception:
        raise HTTPException(503, "Озвучка недоступна; можно использовать голос браузера")



@app.get("/media/{name}")
def media(name: str):
    path = store.media_dir() / name
    if not re.fullmatch(r"[a-f0-9]{32}\.[a-z0-9]{2,5}", name) or path.is_symlink() or not path.is_file():
        raise HTTPException(404, "Файл не найден")
    return FileResponse(path, headers={"X-Content-Type-Options": "nosniff"})


@app.get("/")
def index():
    return FileResponse(config.FRONTEND_DIR / "index.html")


app.mount("/", StaticFiles(directory=config.FRONTEND_DIR), name="frontend")
