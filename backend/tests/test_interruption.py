import unittest

from pipecat.frames.frames import LLMContextFrame
from pipecat.processors.aggregators.llm_context import LLMContext

import pipeline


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


if __name__ == "__main__":
    unittest.main()
