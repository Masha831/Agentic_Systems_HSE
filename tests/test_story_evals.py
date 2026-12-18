import unittest

from backend.evals.run_stories import load_cases
from backend.evals.score_stories import chapter_checks, metrics, score_one, summarize


class StoryScores(unittest.TestCase):
    def setUp(self):
        self.case = load_cases()[0]
        self.row = {"archivist": {"add": {"people": [{}, {}, {}], "places": [{}]}}}
        self.review = dict(people=[1, 2, 1], places=[0], events=[], links=[],
                           lost=["dress"], changed={"date": "Июль вместо мая"}, invented=["Оркестр"])

    def test_micro_and_duplicate(self):
        row = score_one(self.case, self.row, self.review)
        self.assertEqual(row["people"], metrics(2, 1, 0))
        self.assertEqual(row["places"], metrics(0, 1, 1))
        self.assertEqual(row["events"]["f1"], 0)
        self.assertEqual(summarize([row])["micro"], metrics(2, 2, 4))
        self.assertEqual(row["editor"], dict(kept=3, lost=1, changed=1, invented=1))
        self.assertEqual(summarize([row])["editor"]["retention"], .6)

    def test_invalid_review(self):
        for change in (dict(people=[1]), dict(people=[1, 2, 3]), dict(lost=["unknown"]),
                       dict(lost=["date"]), dict(lost=["dress", "dress"])):
            with self.subTest(change=change), self.assertRaises(ValueError):
                score_one(self.case, self.row, self.review | change)

    def test_links_and_quotes(self):
        row = {"archivist": {}, "editor": {"blocks": [
            {"t": "p", "text": "[[p:vera|Вера]] [[vera|Вера]] [[l:unknown|Тула]]"},
            {"t": "quote", "text": "Платье у Нины было голубое."},
        ]}}
        checks = chapter_checks(self.case, row)
        self.assertEqual(len(checks["invalid_tokens"]), 2)
        self.assertEqual(checks["exact_quotes"], 1)
