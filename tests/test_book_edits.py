"""Edits must survive reload without replacing neighbouring edits or touching the originals."""
import io
import unittest
from unittest.mock import patch

from PIL import Image
import test_voice
from backend.app import store


class BookEdits(unittest.TestCase):
    def setUp(self):
        self.client = test_voice.TestClient(test_voice.app)
        self.story = self.client.post('/api/stories', json={
            'quick': True, 'title': 'Тест', 'narrator': 'Я'
        }).json()['id']
        self.addCleanup(store.delete_story, self.story)
        self.blocks = [{'t': 'p', 'text': 'Мой текст', 'src': 's1'},
                       {'t': 'slot', 'caption': 'Дом', 'src': 's1'},
                       {'t': 'quote', 'text': 'Цитата', 'src': 's1'}]
        store.put('chapter', self.story, {'title': 'Дача', 'blocks': self.blocks, 'story': self.story, 'sources': ['s1']})
        self.url = f'/api/chapters/{self.story}/blocks/'

    def change(self, i, value):
        return self.client.patch(self.url + str(i), json={'previous': self.blocks[i], 'value': value})

    def test_rename_and_edit_are_independent(self):
        url = f'/api/chapters/{self.story}/title'
        def rename(value):
            return self.client.patch(url, json={'previous': 'Дача', 'value': value})
        self.assertEqual(rename('  ').status_code, 400)
        self.assertEqual(rename('а' * 101).status_code, 422)
        self.assertEqual(rename(' Веранда  летом ').json(), {'title': 'Веранда летом'})
        self.assertEqual(self.change(0, 'Новый абзац').status_code, 200)
        self.assertEqual(rename('Веранда летом').status_code, 200)
        self.assertEqual(rename('Соседняя вкладка').status_code, 409)
        chapter = self.client.get('/api/state').json()['chapters'][self.story]
        self.assertEqual(chapter['blocks'][0]['text'], 'Новый абзац')
        self.assertEqual(chapter['title'], 'Веранда летом')

    def test_independent_edits_retries_and_stale_tab(self):
        self.assertEqual(self.change(0, 'Новое').status_code, 200)
        self.assertEqual(self.change(0, 'Новое').status_code, 200)
        self.assertEqual(self.change(0, 'Другое').status_code, 409)
        self.assertEqual(self.change(2, 'Подмена цитаты').status_code, 400)
        self.assertEqual(self.change(0, '  ').status_code, 400)
        buf = io.BytesIO()
        Image.new('RGB', (32, 16)).save(buf, 'PNG')
        with patch('backend.app.photo_analysis.analyze') as analyze:
            res = self.client.post('/api/uploads', files={'file': ('a.png', buf.getvalue(), 'image/png')},
                                   data={'gallery_story': self.story})
            analyze.assert_not_called()
        self.assertEqual(res.status_code, 200)
        src = res.json()['src']
        self.assertEqual(self.change(1, src).status_code, 200)
        doc = self.client.get('/api/state').json()['chapters'][self.story]
        self.assertEqual(doc['blocks'][0], self.blocks[0] | {'text': 'Новое', 'edited': True})
        self.assertEqual(doc['blocks'][1]['img'], {'src': src, 'w': 32, 'h': 16, 'alt': 'Дом'})
        self.assertEqual(doc['blocks'][1]['src'], 's1')
        self.assertEqual(doc['blocks'][2], self.blocks[2])
        self.assertEqual(doc['sources'], ['s1'])

    def test_unrelated_or_external_photo_is_refused(self):
        for src in ('https://example.org/pic.png', '/media/' + 'f'*32 + '.jpg'):
            self.assertEqual(self.change(1, src).status_code, 400)
        self.assertEqual(store.get('chapter', self.story)['blocks'], self.blocks)

    def test_relationship_edit_preserves_person_and_evidence(self):
        old = {'to': 'person2', 'label': 'Брат', 'src': 's1'}
        store.put('person', self.story, {'story': self.story, 'links': [old]})
        url = f'/api/people/{self.story}/links/0'
        self.assertEqual(self.client.patch(url, json={'previous': old, 'value': 'Сын'}).status_code, 200)
        self.assertEqual(self.client.patch(url, json={'previous': old, 'value': 'Отец'}).status_code, 409)
        doc = self.client.get('/api/state').json()['people'][self.story]
        self.assertEqual(doc['links'], [old | {'label': 'Сын', 'edited': True}])
