"""Synthetic stories only; no connection to a printer or billing service."""

import base64
import hashlib
import unittest
from io import BytesIO
from unittest.mock import patch

import pypdfium2 as pdfium
import test_voice  # sets temporary DB and media paths before importing the app
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import print_book, store


class PrintOrders(unittest.TestCase):
    def setUp(self):
        self.client = test_voice.TestClient(test_voice.app)
        story = self.client.post('/api/stories', json={'title': 'Книга & лето', 'narrator': 'Анна'}).json()
        self.sid = story['id']
        self.addCleanup(store.delete_story, self.sid)
        self.path = '/api/stories/' + self.sid + '/print/'
        self.item = {
            'story': self.sid,
            'title': 'Под окном',
            'blocks': [
                {'t': 'p', 'text': '[[p:id|Виктор]] & Анна <летом>'},
                {'t': 'slot', 'caption': 'Черновик'},
            ],
        }
        store.put('chapter', self.sid, self.item)
        store.put('chapter', self.sid + '-extra', self.item | {'title': 'Лишняя глава'})
        saved = store.get('story', self.sid)
        saved['chapters'] = [self.sid]
        store.put('story', self.sid, saved)

    def preview(self, cover='ink'):
        response = self.client.post(self.path + 'preview', json={'cover': cover})
        response.raise_for_status()
        return response.json()

    def test_snapshot_idempotent_download_and_delete(self):
        preview = self.preview()
        self.assertEqual(len(preview['pages']), 2)
        Image.open(BytesIO(base64.b64decode(preview['pages'][1]))).verify()
        data = {'cover': 'ink', 'copies': 3, 'revision': preview['revision']}
        post = lambda: self.client.post(self.path + 'orders', json=data).json()
        order = post()
        self.assertEqual(post(), order)
        self.assertEqual(self.client.get(self.path + 'orders').json(), [order])
        url = self.path + 'orders/' + order['id'] + '/pdf'
        store.put('chapter', self.sid, self.item | {'title': 'Новый текст'})
        response = self.client.get(url)
        self.assertEqual(response.headers['cache-control'], 'no-store')
        self.assertEqual(hashlib.sha256(response.content).hexdigest(), data['revision'])
        with pdfium.PdfDocument(response.content) as pdf:
            self.assertEqual(len(pdf), 2)
            page = pdf[1]
            text = page.get_textpage().get_text_bounded()
            self.assertIn('Под окном', text)
            self.assertIn('Виктор & Анна <летом>', text)
            self.assertNotIn('Черновик', text)
        store.delete_story(self.sid)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_changed_cover_or_chapter_requires_new_preview(self):
        rev = self.preview()['revision']
        for cover in ('linen', 'wine', 'ink'):
            if cover == 'ink':
                store.put('chapter', self.sid, self.item | {'title': 'Правка'})
            response = self.client.post(
                self.path + 'orders', json={'cover': cover, 'copies': 2, 'revision': rev}
            )
            self.assertEqual(response.status_code, 409)
        self.assertEqual(self.client.get(self.path + 'orders').json(), [])

    def test_edit_during_render_cannot_commit_stale_snapshot(self):
        rev = self.preview()['revision']
        render = print_book.render

        def change(*args):
            pdf = render(*args)
            store.put('chapter', self.sid, self.item | {'title': 'Пока шла сборка'})
            return pdf

        with patch.object(print_book, 'render', side_effect=change):
            response = self.client.post(
                self.path + 'orders', json={'cover': 'ink', 'copies': 1, 'revision': rev}
            )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.client.get(self.path + 'orders').json(), [])

    def test_reject_invalid_quantity_cover_and_unexpected_payment_fields(self):
        data = {'cover': 'ink', 'copies': 1, 'revision': '0' * 64}
        for change in [{'copies': n} for n in [0, 21, True, 2.2]] + [{'cover': 'invalid'}, {'payment': 'no'}]:
            self.assertEqual(self.client.post(self.path + 'orders', json=data | change).status_code, 422)

    def test_two_guests_cannot_access_each_others_seed_story_orders(self):
        a, b = TestClient(test_voice.app), TestClient(test_voice.app)
        for client in (a, b):
            client.get('/api/state').raise_for_status()
        path = '/api/stories/move/print/'
        rev = a.post(path + 'preview', json={'cover': 'wine'}).json()['revision']
        saved = a.post(path + 'orders', json={'cover': 'wine', 'copies': 20, 'revision': rev}).json()
        url = path + 'orders/' + saved['id'] + '/pdf'
        self.assertEqual(a.get(url).status_code, 200)
        self.assertEqual(b.get(url).status_code, 404)
        self.assertEqual(b.get(path + 'orders').json(), [])
        self.assertEqual(TestClient(test_voice.app).get(url).status_code, 401)

    def test_empty_chapters_and_missing_or_remote_photo_fail_closed(self):
        for src in (
            '/media/' + 'a' * 32 + '.jpg',
            'https://example.org/a.jpg',
            'assets/img/../../secret.jpg',
        ):
            store.put('chapter', self.sid, self.item | {'blocks': [{'t': 'fig', 'img': {'src': src}}]})
            self.assertEqual(self.client.post(self.path + 'preview', json={'cover': 'ink'}).status_code, 400)
        story = store.get('story', self.sid)
        store.put('story', self.sid, story | {'chapters': []})
        self.assertEqual(self.client.post(self.path + 'preview', json={'cover': 'ink'}).status_code, 400)

    def test_long_chapter_continues_across_pages(self):
        store.put(
            'chapter',
            self.sid,
            self.item | {'blocks': [{'t': 'p', 'text': 'Шёл поезд. ' * 500 + 'Приехали.'}]},
        )
        self.assertGreater(len(self.preview('linen')['pages']), 3)
