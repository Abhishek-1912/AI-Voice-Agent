"""The typed test chat: the same rules as a voice call, one line at a time."""
import asyncio
import threading
import unittest
from datetime import datetime

import disclosure
import rules
from agent import chat
from tests.test_agent import BUSINESS, PLAIN

NOW = datetime(2026, 12, 14, 11, 0, tzinfo=rules.IST)
TAKEN = "2026-12-15T17:00:00+05:30"


class Model:
    """Stands in for the language model: reads times when asked for JSON, else answers."""

    def __init__(self, time="17:00"):
        self.time, self.asked = time, []

    def __call__(self, system, messages, max_tokens, temperature):
        if "work out the appointment" in system:
            return f'{{"date": "2026-12-15", "time": "{self.time}"}}'
        self.asked.append((system, messages))
        return "Model reply."


def ask(*lines, state=None, model=None, booked=(), **settings):
    messages = [{"role": "assistant" if i % 2 == 0 else "user", "content": text} for i, text in enumerate(lines)]
    body = chat.Chat.model_validate(
        {"agent": {**PLAIN, **settings}, "business": BUSINESS, "context": {"booked": list(booked)}, "messages": messages, "state": state or {}}
    )
    return chat.turn_of(body, model or Model(), NOW)


class Chat(unittest.TestCase):
    def test_it_opens_as_a_voice_call_does(self):
        answer = ask()
        self.assertEqual(answer["reply"], disclosure.opening("Hello.", "en-IN"))
        self.assertEqual(answer["trace"]["by"], "opening")
        self.assertIn("Never say or suggest you are a human", answer["prompt"])

    def test_the_model_answers_with_the_prompt_of_the_employee(self):
        model = Model()
        answer = ask("Hi", "What are your fees?", model=model)
        self.assertEqual((answer["reply"], answer["trace"]["by"]), ("Model reply.", "model"))
        system, messages = model.asked[0]
        self.assertEqual(system, answer["prompt"])
        self.assertEqual([m["content"] for m in messages], ["Hi", "What are your fees?"])

    def test_a_free_time_is_noted_and_kept(self):
        model = Model()
        answer = ask("Hi", "tomorrow at 5 pm", model=model)
        self.assertIn("it is free", model.asked[0][1][-1]["content"])
        self.assertEqual(answer["trace"]["verdict"], "free")
        self.assertEqual(answer["state"]["slot"], TAKEN)

    def test_a_taken_time_offers_others_without_the_model(self):
        model = Model()
        answer = ask("Hi", "tomorrow at 5 pm", model=model, booked=[TAKEN])
        self.assertEqual(model.asked, [])
        self.assertIn("that time is not free", answer["reply"])
        self.assertEqual((answer["trace"]["by"], answer["trace"]["verdict"]), ("rules", "taken"))
        self.assertTrue(answer["state"]["offered"])
        self.assertIsNone(answer["state"]["slot"])
        self.assertEqual(len(answer["state"]["others"]), 2)
        # What was offered is remembered for the next line.
        second = ask("Hi", "tomorrow at 5 pm", answer["reply"], "the first one", state=answer["state"], model=Model("17:30"), booked=[TAKEN])
        self.assertEqual(second["state"]["slot"], "2026-12-15T17:30:00+05:30")

    def test_a_handoff_is_said_and_remembered(self):
        handoff = {"enabled": True, "onRequest": True, "topics": [], "message": "We will call you.", "notifyUserId": None}
        answer = ask("Hi", "I want to talk to a person", handoff=handoff)
        self.assertEqual((answer["reply"], answer["trace"]["handoff"]), ("We will call you.", "asked for a person"))
        self.assertEqual(answer["state"]["handoff"], "asked for a person")

    def test_the_last_line_must_be_the_callers(self):
        with self.assertRaises(ValueError):
            ask("Hi")

    def test_a_state_made_up_by_the_browser_does_not_break_it(self):
        answer = ask("Hi", "What are your fees?", state={"offered": True, "others": [TAKEN]})
        self.assertEqual(answer["trace"]["by"], "model")
        with self.assertRaises(ValueError):
            ask("Hi", "tomorrow", state={"slot": "0001-01-01T00:00:00+14:00"})


class Lane(unittest.IsolatedAsyncioTestCase):
    """Typed tests have threads of their own, so they cannot keep a caller waiting."""

    async def test_one_business_may_run_only_a_few_at_once(self):
        lane, release = chat.Lane(workers=4, each=2, waiting=3), threading.Event()
        first = [asyncio.ensure_future(lane.run(1, release.wait)) for _ in range(2)]
        await asyncio.sleep(0)
        with self.assertRaises(chat.Busy):
            await lane.run(1, release.wait)
        other = asyncio.ensure_future(lane.run(2, release.wait))
        await asyncio.sleep(0)
        with self.assertRaises(chat.Busy):  # three are waiting in all
            await lane.run(3, release.wait)
        release.set()
        await asyncio.gather(*first, other)
        self.assertTrue(await lane.run(1, lambda: True))

    async def test_it_does_not_use_the_threads_calls_use(self):
        name = await chat.Lane().run(1, lambda: threading.current_thread().name)
        self.assertTrue(name.startswith("typed-test"), name)


if __name__ == "__main__":
    unittest.main()
