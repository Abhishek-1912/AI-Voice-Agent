import asyncio
import threading
import unittest
from unittest import mock

from pipecat.frames.frames import LLMContextFrame
from pipecat.processors.aggregators.llm_context import LLMContext

import pipeline
import rules


class InterruptionTests(unittest.IsolatedAsyncioTestCase):
    async def test_the_model_is_told_where_it_was_cut_off_and_the_note_is_not_saved(self):
        guard = pipeline.Guard("en-IN", {"saying": "We are open from nine", "slot": None, "booked": set(), "hours": (540, 1260, 0)})
        sent = []

        async def push(frame, direction=None):
            sent.append(frame)

        guard.push_frame = push
        guard.cut_off = "We are open from nine"
        context = LLMContext([{"role": "user", "content": "Where are you?"}])
        await guard.answer(LLMContextFrame(context))
        asked = sent[0].context.get_messages()[-1]["content"]
        self.assertIn('you were saying: "We are open from nine"', asked)
        self.assertEqual(context.get_messages()[-1]["content"], "Where are you?")

    async def test_a_time_check_cut_off_by_the_caller_books_nothing(self):
        call = {"saying": "", "slot": None, "booked": set(), "hours": (0, 1440, 0)}
        guard = pipeline.Guard("en-IN", call)
        began, release, ended = threading.Event(), threading.Event(), threading.Event()

        def slow(history, now, complete):
            began.set()
            release.wait(5)
            ended.set()
            return now.replace(hour=23, minute=0, second=0, microsecond=0) + rules.timedelta(days=1)

        context = LLMContext([{"role": "user", "content": "Tomorrow at 11 pm"}])
        with mock.patch.object(rules, "asked_time", slow):
            turn_ = asyncio.create_task(guard.answer(LLMContextFrame(context)))
            self.assertTrue(await asyncio.to_thread(began.wait, 5))
            turn_.cancel()  # the caller spoke again
            with self.assertRaises(asyncio.CancelledError):
                await turn_
            release.set()
            self.assertTrue(await asyncio.to_thread(ended.wait, 5))
            await asyncio.sleep(0.1)
        self.assertIsNone(call["slot"])


if __name__ == "__main__":
    unittest.main()
