"""Сквозные проверки на временной БД, без облачных запросов."""
import io
import unittest
from unittest.mock import AsyncMock, patch

import test_voice  # noqa: F401 — настраивает временную БД и MOCK до импорта приложения
from archive_client import TestClient
from PIL import Image

from backend.app import config, llm, store
from backend.app.agents.editor import editor
from backend.app.discoveries import Hypothesis, Reply
from backend.app.main import app
from backend.app.models import EditorResult


class Discoveries(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.sid = self.client.post("/api/stories", json={"title": "Поезд", "narrator": "Анна"}).json()["id"]
        self.root = f"/api/stories/{self.sid}/"
        self.addCleanup(store.delete_story, self.sid)

    def post(self, path, status=200, **body):
        r = self.client.post(self.root + path, json=body)
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def save(self, kind, status=200, **fields):
        return self.post("discoveries", status, kind=kind, **fields)

    def photo(self, story=None):
        buf = io.BytesIO()
        Image.new("RGB", (48, 48)).save(buf, "PNG")
        return self.client.post("/api/uploads", data={"gallery_story": story} if story else {}, files={"file": ("case.png", buf.getvalue(), "image/png")}).json()

    def episode(self):
        self.post("answers", text="Зовите меня Аня", typed=True)
        src = self.post("answers", text="В 1974 году ехали с Верой в Омск.", typed=True)["sourceId"]
        who = self.save("participant", source=src, author="Вера")["person"]
        return {"source": src, "person": who, "author": "Вера", "text": "Мы поехали в 1975 году."}

    def test_stale_tab_answer_is_not_added_to_next_chapter(self):
        self.episode()
        url = self.root + "answers"
        data = {"typed": True, "session": 1, "text": "На станции был киоск."}
        headers = {"Idempotency-Key": "station-episode"}
        original = self.client.post(url, json=data, headers=headers)
        self.assertEqual(original.status_code, 200)
        self.post("chapters?session=1")
        sources = store.list_("source", self.sid)
        replay = self.client.post(url, json=data, headers=headers)
        self.assertEqual(replay.json()["sourceId"], original.json()["sourceId"])
        for options in ({}, {"Idempotency-Key": "later-episode"}):
            stale = self.client.post(url, json=data, headers=options)
            self.assertEqual(stale.status_code, 409)
            self.assertEqual(stale.json()["detail"]["currentSession"], 2)
        self.assertEqual(store.list_("source", self.sid), sources)
        saved = self.client.post(url, json=data | {"session": 2}, headers=options)
        self.assertEqual(saved.json()["source"]["session"], 2)

    def test_chapter_retry_returns_edited_copy_without_closing_next_interview(self):
        self.episode()
        first = self.post("chapters?session=1")
        cid = first["chapterId"]
        self.assertEqual(first["chapter"]["session"], 1)
        renamed = self.client.patch(f"/api/chapters/{cid}/title",
                                    json={"previous": first["chapter"]["title"], "value": "Наш поезд"})
        self.assertEqual(renamed.status_code, 200)
        new_id = self.post("answers", text="А летом мы поехали в Тулу.", typed=True)["sourceId"]
        with patch.object(editor, "run", AsyncMock()) as run:
            retry = self.post("chapters?session=1")
            self.post("chapters?session=3", 400)
            run.assert_not_awaited()
        self.assertEqual(retry["chapterId"], cid)
        self.assertEqual(retry["chapter"]["title"], "Наш поезд")
        self.assertEqual(retry["story"]["interview"]["session"], 2)
        self.assertEqual(retry["story"]["chapters"], [cid])
        self.assertEqual(self.post("chapters?session=2")["chapter"]["sources"], [new_id])

    def test_chapter_transaction_rolls_back_if_story_was_removed(self):
        cid = self.sid + "-missing"
        with self.assertRaises(KeyError):
            store.save_chapter(cid, {"story": cid}, {"id": cid})
        self.assertIsNone(store.get("chapter", cid))

    def test_version_retries_are_idempotent_and_cannot_replace_previous_text(self):
        fields = self.episode()
        key = "a" * 32
        first = self.save("version", **fields, request_id=key)
        self.assertEqual(self.save("version", **fields, request_id=key), first)
        self.save("version", 409, **(fields | {"text": "Иная версия"}), request_id=key)
        self.assertEqual(store.list_("discovery", self.sid), {first["id"]: first["entry"]})
        another = self.save("version", **fields, request_id="b" * 32)
        self.assertNotEqual(first["id"], another["id"])
        self.assertNotEqual(self.save("version", **fields)["id"], first["id"])

    def test_photo_on_introduction_reaches_one_source_and_one_chapter_block(self):
        image = self.photo()
        intro = self.post("answers", text="Я Анна", typed=True, photo=image)
        self.assertIsNone(intro["source"]["photo"])
        self.assertEqual(intro["story"]["interview"]["photo"]["src"], image["src"])
        self.assertEqual(intro["question"]["topic"], "photo")
        x = self.post("answers", text="Это наш дом.", typed=True)
        self.assertEqual(x["source"]["photo"]["src"], image["src"])
        self.assertIsNone(self.post("answers", text="Там жили десять лет.", typed=True)["source"]["photo"])
        chapter = self.client.post(self.root + "chapters").json()["chapter"]
        self.assertNotIn(intro["sourceId"], chapter["sources"])
        self.assertEqual([(b["img"]["src"], b["src"]) for b in chapter["blocks"] if b["t"] == "fig"],
                         [(image["src"], x["sourceId"])])

    def test_version_keeps_original_and_is_bound_to_story(self):
        data = self.episode()
        original = store.get("source", data["source"])
        self.assertIn(data["person"], original["people"])
        self.save("version", 400, **(data | {"person": "viktor"}))
        self.save("version", 400, **(data | {"source": "src4"}))
        self.save("version", 400, **(data | {"text": "  "}))
        self.save("version", 400, **(data | {"source": self.sid + "-1-1"}))
        name = self.sid + ".wav"
        url = "/media/" + name
        store.put("audio", name, {"story": "move", "url": url})
        self.addCleanup(store.delete, "audio", name)
        self.save("version", 400, **data, audio=url)
        store.put("audio", name, {"story": self.sid, "url": url})
        saved = self.save("version", **data, audio=url)
        self.assertEqual(store.get("source", data["source"]), original)
        state = self.client.get("/api/state").json()
        self.assertEqual(state["discoveries"][saved["id"]]["text"], data["text"])
        self.assertIn(saved["id"], self.post("assistant", question="1975")["refs"])
        self.assertEqual(self.post("compare", version=saved["id"])["mode"], "local")
        self.assertEqual(self.client.post("/api/stories/move/compare", json={"version": saved["id"]}).status_code, 400)
        store.delete_story(self.sid)
        self.assertIsNone(store.get("discovery", saved["id"]))

    def test_age_and_findings_edit_in_place(self):
        self.save("age", 400, birth=2190, age=20)
        self.save("age", 422, birth=1943, age=-1)
        key = self.save("age", age=20, birth=1943, text="Работа")["id"]
        self.assertEqual(self.save("age", age=20, birth=1943, text="Учёба")["id"], key)
        self.save("age", age=30, birth=1943, text="Переезд")
        self.save("finding", key="date:A", text="Проверить")
        self.save("finding", key="date:A", text="Уточнили")
        self.assertEqual(len(store.list_("discovery", self.sid)), 3)

    def test_unchecked_photo_is_distinct_from_empty_list(self):
        data = self.episode()
        image = self.photo(self.sid)["src"]
        self.assertEqual(self.client.post("/api/stories/move/discoveries",
                         json={"kind": "photo", "image": image}).status_code, 400)
        self.save("photo", 400, image="https://invalid.example/file.png")
        self.save("photo", 400, image=image, present=["viktor"])
        key = self.save("photo", image=image, checked=False)["id"]
        self.assertIsNone(store.get("discovery", key)["present"])
        self.assertEqual(self.save("photo", image=image)["entry"]["present"], [])
        self.assertEqual(self.save("photo", image=image, present=[data["person"]] * 2)["id"], key)
        self.assertEqual(store.get("discovery", key)["present"], [data["person"]])

    def test_gallery_retry_preserves_people_and_is_scoped_to_story(self):
        pid = self.episode()["person"]
        image = self.photo(self.sid)["src"]
        tagged = self.save("photo", image=image, present=[pid])
        repeated = self.photo(self.sid)["src"]
        self.assertEqual(image, repeated)
        self.assertEqual(self.save("photo", image=repeated, checked=False), tagged)
        self.assertEqual(len(store.list_("gallery_image", self.sid)), 1)
        other = self.client.post("/api/stories", json={"title": "Другая", "narrator": "Я"}).json()["id"]
        self.addCleanup(store.delete_story, other)
        self.assertNotEqual(self.photo(other)["src"], image)
        self.save("photo", image=image, present=[])
        self.assertEqual(self.save("photo", image=image, checked=False)["entry"]["present"], [])

    def test_upload_keeps_phone_orientation_and_rejects_truncated_jpeg(self):
        data = io.BytesIO()
        exif = Image.Exif()
        exif[274] = 6
        Image.new("RGB", (80, 40)).save(data, "JPEG", exif=exif)
        def send(raw):
            return self.client.post("/api/uploads", data={"gallery_story": self.sid},
                                    files={"file": ("phone.jpg", raw, "image/jpeg")})
        photo = send(data.getvalue()).json()
        self.assertEqual((photo["w"], photo["h"]), (40, 80))
        self.assertEqual(self.client.get(photo["src"]).content, data.getvalue())
        self.assertEqual(send(data.getvalue()[:-10]).status_code, 400)

    def test_assistant_scopes_and_validates_references(self):
        data = self.episode()
        self.assertEqual(self.post("assistant", question="Кто такой Виктор?")["refs"], [])
        self.assertEqual(self.post("assistant", question="Проверить даты")["page"], "detective")
        self.assertEqual(self.post("assistant", question="Кого ещё спросить?")["page"], "ticket")
        self.post("assistant", 400, question=" ")
        with patch.object(config, "MOCK", False), patch.object(llm, "structured", new_callable=AsyncMock) as run:
            run.return_value = Reply(answer="Неверная история", refs=["src4"])
            answer = self.post("assistant", question="Кто такая Вера?")
            self.assertNotIn("Виктор", run.call_args.args[1])
            self.assertEqual(answer["mode"], "fallback")
            self.assertEqual(answer["refs"], [data["source"]])
            run.return_value = Reply(answer="Вера", refs=[data["source"]])
            self.assertEqual(self.post("assistant", question="Кто ехал?")["mode"], "ai")
            run.side_effect = TimeoutError("secret provider diagnostics")
            answer = self.post("assistant", question="1974")
            self.assertNotIn("secret", str(answer))
            self.assertEqual(answer["mode"], "fallback")

    def test_detective_checks_only_requested_pair(self):
        data = self.episode()
        v = self.save("version", **data)["id"]
        with patch.object(config, "MOCK", False), patch.object(llm, "structured", new_callable=AsyncMock) as run:
            run.return_value = Hypothesis(difference="Разные годы", hypothesis="Две поездки?", question="Был ли билет?")
            self.assertEqual(self.post("compare", version=v)["question"], "Был ли билет?")
            self.assertIn("1974", run.call_args.args[1])
            self.assertIn("1975", run.call_args.args[1])
            self.assertNotIn("Зовите", run.call_args.args[1])
        self.assertEqual(len(store.list_("discovery", self.sid)), 1)

    def test_narration_posts_text_and_disables_cache(self):
        with patch("backend.app.speech.synthesize", new_callable=AsyncMock, return_value=b"test mp3") as run:
            r = self.client.post("/api/tts", json={"text": "Был ли билет?"})
            run.assert_awaited_once_with("Был ли билет?")
            self.assertEqual(r.headers["cache-control"], "no-store")
            self.assertEqual(r.content, b"test mp3")

    def test_editor_does_not_attribute_invented_quotes_or_images(self):
        ctx = {"session_sources": {"a": {"text": "Приехали вчера."}}, "people": {}, "places": {}}
        res = EditorResult(title="Дом", blocks=[{"t": "quote", "src": "a", "text": "Не из ответа"},
            {"t": "quote", "src": "missing", "text": "Приехали вчера."}, {"t": "fig"},
            {"t": "quote", "src": "a", "text": "Приехали вчера."}])
        self.assertEqual([b.text for b in editor.postprocess(res, ctx).blocks], ["Приехали вчера."])
        unverified = EditorResult(title="Дом", blocks=[{"t": "p", "src": "foreign", "text": "Вымысел"}])
        block = editor.postprocess(unverified, ctx).blocks[0]
        self.assertEqual((block.src, block.text), ("a", "Приехали вчера."))
