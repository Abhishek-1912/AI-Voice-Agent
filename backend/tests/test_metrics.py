import unittest

from metrics import CallMetrics, counters, prometheus


class Metrics(unittest.TestCase):
    def test_each_step_keeps_its_count_average_and_worst(self):
        m = CallMetrics()
        for value in (0.2, 0.4):
            m.add("llm", value)
        m.add("stt", 0.1)
        self.assertEqual(m.summary(), {"llm": {"count": 2, "average": 0.3, "max": 0.4}, "stt": {"count": 1, "average": 0.1, "max": 0.1}})

    def test_values_that_mean_nothing_are_ignored(self):
        m = CallMetrics()
        for value in (0, -1, 999):
            m.add("tts", value)
        self.assertEqual(m.summary(), {})

    def test_an_ended_call_adds_to_the_totals(self):
        m = CallMetrics()
        m.add("llm", 0.5)
        m.add("llm", 1.5)
        added = counters("FAILED", "voice pipeline error", 12, m)
        self.assertEqual(added['calls_total{state="FAILED"}'], 1)
        self.assertEqual(added['call_failures_total{reason="voice pipeline error"}'], 1)
        self.assertEqual(added["call_seconds_total"], 12)
        self.assertEqual(added['latency_seconds_sum{step="llm"}'], 2.0)
        self.assertEqual(added['latency_seconds_count{step="llm"}'], 2)

    def test_the_text_for_a_monitoring_system(self):
        text = prometheus({"call_seconds_total": "12"}, [{"id": "a", "active": 1, "max": 5}], lines=1)
        self.assertIn("vaani_call_seconds_total 12\n", text)
        self.assertIn('vaani_worker_active_calls{worker="a"} 1\n', text)
        self.assertIn('vaani_worker_capacity{worker="a"} 5\n', text)
        self.assertIn("vaani_workers 1\n", text)
        self.assertIn("vaani_lines_in_use 1\n", text)


if __name__ == "__main__":
    unittest.main()


class Usage(unittest.TestCase):
    def test_tokens_and_characters_are_added_up(self):
        counted = CallMetrics()
        counted.add_usage(llm_in=100, llm_out=20)
        counted.add_usage(llm_in=50, llm_out=5, tts_characters=40)
        counted.add_usage(tts_characters=-3)
        self.assertEqual(counted.usage, {"llmIn": 150, "llmOut": 25, "ttsCharacters": 40})
