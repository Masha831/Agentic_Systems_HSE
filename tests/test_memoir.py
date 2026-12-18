"""Direct recording, provisional cues and the boundary between chapters."""
import unittest
from unittest.mock import AsyncMock, patch

import test_voice
from backend.app import config, live_cues, store


class MemoirTests(unittest.TestCase):
    def setUp(self):
        self.client = test_voice.TestClient(test_voice.app)
        self.story = self.create()
        self.url = '/api/stories/' + self.story['id']

    def create(self, **data):
        req = {'quick': True, 'narrator': 'Я', 'relation': 'я', 'title': 'Мои воспоминания'}
        response = self.client.post('/api/stories', json=req | data)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_first_answer_in_chapter_and_next_session_is_separate(self):
        self.assertNotEqual(self.story['interview']['question']['topic'], 'intro')
        answer = self.client.post(self.url + '/answers', json={'text': 'Летом ездили к бабушке.',
                                 'prompts': ['Что было дальше?']}).json()
        self.assertFalse(answer['source']['intro'])
        self.assertEqual(answer['source']['prompts'], ['Что было дальше?'])
        self.assertIn('Что было дальше?', answer['story']['interview']['asked'])
        self.assertIn(answer['story']['narratorId'], answer['updatedPeople'])
        first = self.client.post(self.url + '/chapters').json()['chapter']
        self.assertEqual(first['sources'], [answer['sourceId']])
        self.assertEqual(first['title'], 'Летом ездили к бабушке')
        self.assertEqual(self.client.post(self.url + '/chapters').status_code, 400)
        self.client.get(self.url + '/question')
        second = self.client.post(self.url + '/answers', json={'text': 'А зимой учились кататься.', 'typed': True}).json()
        chapter = self.client.post(self.url + '/chapters').json()['chapter']
        self.assertEqual(chapter['sources'], [second['sourceId']])
        self.assertEqual(chapter['n'], 2)

    def test_photo_is_attached_to_first_source(self):
        photo = {'src': '/media/' + 'a'*32 + '.jpg', 'w': 600, 'h': 400}
        story = self.create(cover=photo)
        self.assertEqual(story['interview']['question']['topic'], 'photo')
        base = '/api/stories/' + story['id']
        answer = self.client.post(base + '/answers', json={'text': 'Мы на веранде.', 'typed': True}).json()
        self.assertEqual(answer['source']['photo']['src'], photo['src'])
        ch = self.client.post(base + '/chapters').json()['chapter']
        self.assertEqual(ch['title'], 'Мы на веранде')
        self.assertTrue(any(b.get('img', {}).get('src') == photo['src'] for b in ch['blocks']))

    def test_cues_are_provisional_and_match_inflected_names(self):
        sid = self.story['id']
        store.put('person', sid + '-vera', {'name': 'Вера', 'story': sid})
        before = store.story_context(sid)
        hints = live_cues.Cue(people=['Анна', 'Анна', 'Я', 'Вера', 'Егор'],
                              places=['Кострома', 'Уфа'], question='Что вы делали на веранде?')
        with patch.object(config, 'MOCK', False), patch.object(live_cues.llm, 'structured', AsyncMock(return_value=hints)):
            cue = self.client.post(self.url + '/cue', json={'text': 'Вера с Анной ездили в Кострому.'}).json()
            self.assertEqual(cue, {'people':['Анна'], 'places':['Кострома'], 'question':hints.question})
            self.assertEqual(store.story_context(sid), before)
            self.assertEqual(self.client.post(self.url + '/cue', json={'text':'x'*8001}).status_code, 422)
            self.assertEqual(self.client.post('/api/stories/no-such/cue', json={'text':'test'}).status_code, 404)
