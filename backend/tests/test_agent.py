import json
import unittest
from datetime import datetime
from pathlib import Path

from pydantic import ValidationError

import rules
from agent import prompt, spec, turn

SAMPLE = json.loads((Path(__file__).resolve().parents[2] / "frontend/tests/fixtures/agent-config.json").read_text(encoding="utf-8"))
NOW = datetime(2026, 12, 14, 11, 0, tzinfo=rules.IST)
PLAIN = {
    **SAMPLE, "role": "", "language": "English", "greeting": "Hello.", "instructions": "Be polite",
    "personality": {"tone": "", "formality": "", "notes": ""}, "rules": {"always": [], "never": []}, "knowledge": [],
    "fields": [{"key": "f1", "label": "Name", "ask": "", "required": False}, {"key": "f2", "label": "reason", "ask": "", "required": False}],
}
BUSINESS = {"name": "Care Clinic", "address": "", "fees": "300", "info": "", "opens": 540, "closes": 1260, "closedDays": 0}


class Settings(unittest.TestCase):
    def test_the_website_sample_is_accepted(self):
        self.assertEqual(spec.AgentSpec.model_validate(SAMPLE).language_code, "te-IN")

    def test_settings_outside_the_limits_are_refused(self):
        for change in ({"language": "Klingon"}, {"instructions": "x" * 4001}, {"maxCallSeconds": 601}, {"schema": 2}):
            with self.assertRaises(ValidationError, msg=change):
                spec.AgentSpec.model_validate({**SAMPLE, **change})


class Prompt(unittest.TestCase):
    def compose(self, settings, **context):
        return prompt.compose(spec.AgentSpec.model_validate(settings), spec.Business.model_validate(BUSINESS), spec.Context(**context), NOW)

    def test_settings_made_from_the_old_form_give_the_same_prompt_as_before(self):
        job = (
            "Be polite\nDetails to collect: Name, reason\n\n"
            "Business information. Answer the caller's questions from this and never guess beyond it:\n"
            "Business name: Care Clinic\nWorking hours: 9:00 AM to 9:00 PM\nWeekly holiday: none, open all days\nFees and prices: 300"
        )
        self.assertEqual(self.compose(PLAIN), rules.system_prompt(job, "en-IN", NOW))

    def test_personality_rules_and_knowledge_are_included_and_the_fixed_rules_stay_last(self):
        text = self.compose(SAMPLE, leadName="Ravi", leadInterest="braces")
        for part in ("warm", "formal", "Patient with older callers.", "Confirm the name", "Give medical advice",
                     "Free parking behind the building.", "You are calling Ravi back", "braces", "Receptionist"):
            self.assertIn(part, text)
        self.assertGreater(text.index("Never say or suggest you are a human"), text.index("Free parking"))


class Turn(unittest.TestCase):
    def state(self):
        return {"slot": None, "booked": set(), "hours": (540, 1260, 0)}

    def test_booking_switched_off_means_no_time_check_and_no_booking(self):
        state = self.state()
        off = spec.AgentSpec.model_validate({**PLAIN, "capabilities": {"booking": False, "qualification": False}})

        def complete(*args):
            raise AssertionError("the model was asked for a time")

        decided = turn.decide_turn([{"role": "user", "content": "tomorrow at 5 pm"}], state, off, NOW, complete)
        self.assertIsInstance(decided, turn.Ask)
        self.assertIsNone(state["slot"])

    def test_a_free_time_is_noted_for_the_model(self):
        state = self.state()
        on = spec.AgentSpec.model_validate(PLAIN)
        decided = turn.decide_turn(
            [{"role": "user", "content": "tomorrow at 5 pm"}], state, on, NOW,
            lambda *args: '{"date": "2026-12-15", "time": "17:00"}',
        )
        self.assertIsInstance(decided, turn.Ask)
        self.assertIn("it is free", " ".join(decided.notes))
        self.assertEqual(state["slot"].hour, 17)


if __name__ == "__main__":
    unittest.main()
