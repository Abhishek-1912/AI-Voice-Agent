import re
import unittest
from datetime import datetime
from pathlib import Path

import lifecycle
import rules

NOW = datetime(2026, 12, 14, 10, 0, tzinfo=rules.IST)  # a Monday


class RuleTests(unittest.TestCase):
    def test_the_time_is_read_by_the_model_given_and_the_day_by_code(self):
        asked = []

        def complete(system, messages, max_tokens, temperature):
            asked.append(messages[0]["content"])
            return '{"date": "2026-12-20", "time": "17:00"}'

        wanted = rules.asked_time([{"role": "user", "content": "tomorrow at 5"}], NOW, complete)
        self.assertEqual(wanted, datetime(2026, 12, 15, 17, 0, tzinfo=rules.IST))
        self.assertEqual(asked, ["Caller: tomorrow at 5"])

    def test_a_summary_drops_details_that_were_not_said(self):
        answer = '{"outcome": "Visit", "summary": "Wants a visit.", "fields": {"Name": "Ravi", "Budget": "not mentioned"}}'
        result = rules.summarize({"transcript": [], "collect": "Name"}, lambda *args: answer)
        self.assertEqual(result["fields"], [{"label": "Name", "value": "Ravi"}])

    def test_a_summary_says_what_the_caller_wanted_and_how_it_went(self):
        answer = '{"outcome": "Visit", "summary": "s", "fields": {}, "intent": "booking", "sentiment": "Positive", "score": 82}'
        result = rules.summarize({"transcript": []}, lambda *args: answer)
        self.assertEqual((result["intent"], result["sentiment"], result["score"]), ("Booking", "Positive", 82))

    def test_an_analysis_outside_the_lists_is_left_empty(self):
        for extra in ('', ', "intent": "Buy shoes", "sentiment": 5, "score": 140', ', "score": true', ', "score": "high"'):
            answer = '{"outcome": "o", "summary": "s", "fields": {}' + extra + '}'
            result = rules.summarize({"transcript": []}, lambda *args, text=answer: text)
            self.assertEqual((result["intent"], result["sentiment"], result["score"]), (None, None, None), extra)

    def test_recordings_are_kept_as_long_as_transcripts(self):
        website = (Path(__file__).parents[2] / "frontend/lib/retention.ts").read_text()
        days = int(re.search(r"RETENTION_DAYS = Number\(process\.env\.RETENTION_DAYS\) \|\| (\d+)", website).group(1))
        self.assertEqual(lifecycle.KEEP_SECONDS, days * 24 * 3600)


if __name__ == "__main__":
    unittest.main()
