import json
import unittest
from datetime import datetime
from pathlib import Path

from pydantic import ValidationError

import rules
from agent import handoff as handoff_rules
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



class Handoff(unittest.TestCase):
    ON = {"enabled": True, "onRequest": True, "topics": ["refund", "ఫిర్యాదు"], "message": "Our team will call you.", "notifyUserId": None}

    def turn(self, *lines, language="English", handoff=None, state=None, booking=True):
        settings = {**PLAIN, "language": language, "handoff": {**self.ON, **(handoff or {})}, "capabilities": {"booking": booking, "qualification": False}}
        state = state if state is not None else {"slot": None, "booked": set(), "hours": (540, 1260, 0)}
        history = [{"role": "user", "content": line} for line in lines]
        # No model may be asked: the rules alone decide.
        decided = turn.decide_turn(history, state, spec.AgentSpec.model_validate(settings), NOW, lambda *args: "{}")
        return decided, state

    def test_asking_for_a_person_is_understood_in_each_language(self):
        for line in (
            "I want to talk to a person", "Can I speak with someone please", "connect me to a human", "No, let me talk to your manager",
            "I don't want this, connect me to a human", "Is there a person I can talk to?",
            "मुझे किसी इंसान से बात करनी है", "मैनेजर से बात कराइए", "मुझे आदमी से बात करना है",
            "నేను మనిషితో మాట్లాడాలి", "ఎవరితోనైనా మాట్లాడించండి", "స్టాఫ్‌తో మాట్లాడాలి", "person తో మాట్లాడాలి",
        ):
            decided, state = self.turn(line)
            self.assertEqual(decided, turn.Say("Our team will call you."), line)
            self.assertEqual(state["handoff"], "asked for a person", line)

    def test_other_words_do_not_hand_the_call_over(self):
        for line in (
            "Are you a human?", "Am I talking to a person?", "I don't want to talk to a person", "No need to speak to anyone",
            "क्या मैं किसी इंसान से बात कर रहा हूँ?", "मुझे किसी से बात नहीं करनी",
            "నేను మనిషితో మాట్లాడుతున్నానా?", "ఎవరితో మాట్లాడాల్సిన అవసరం లేదు",
            "My husband is a manager", "I want to visit tomorrow",
        ):
            decided, state = self.turn(line, booking=False)
            self.assertEqual(decided, turn.Ask(), line)
            self.assertFalse(state.get("handoff"), line)

    def test_a_topic_of_the_business_hands_over(self):
        self.assertEqual(self.turn("I want a Refund now")[1]["handoff"], "topic: refund")
        self.assertEqual(self.turn("నా ఫిర్యాదులు ఉన్నాయి", language="Telugu")[1]["handoff"], "topic: ఫిర్యాదు")
        self.assertFalse(self.turn("Is it refundable?", booking=False)[1].get("handoff"))

    def test_nothing_happens_when_it_is_off(self):
        self.assertFalse(self.turn("I want to talk to a person", handoff={"enabled": False}, booking=False)[1].get("handoff"))
        self.assertFalse(self.turn("I want to talk to a person", handoff={"onRequest": False}, booking=False)[1].get("handoff"))

    def test_without_a_message_of_its_own_it_promises_only_a_call_back(self):
        for language in ("English", "Hindi", "Telugu"):
            decided, _ = self.turn("I want to talk to a person", language=language, handoff={"message": ""})
            self.assertEqual(decided.text, handoff_rules.PROMISE[spec.LANGUAGE_CODES[language]])

    def test_it_wins_over_a_time_and_is_kept_when_the_caller_speaks_again(self):
        decided, state = self.turn("I want to come tomorrow at 5", "actually let me talk to a person")
        self.assertEqual(decided, turn.Say("Our team will call you."))
        # Words said after asking, before any answer, do not lose the request.
        decided, state = self.turn("let me talk to a person", "hello?")
        self.assertEqual(state["handoff"], "asked for a person")

    def test_a_topic_said_again_is_left_to_the_model(self):
        _, state = self.turn("refund please")
        decided, _ = self.turn("about the refund", state=state, booking=False)
        self.assertEqual(decided, turn.Ask())
        self.assertEqual(state["handoff"], "topic: refund")

    def test_talking_about_talking_is_not_asking_for_a_person(self):
        for line in (
            "I'll talk to someone and let you know", "I will speak to someone at home first", "I want to talk to my manager before deciding",
            "I had to talk to the staff there",
            "मैं किसी से बात करके बताऊंगा", "मैंने कल आपके स्टाफ से बात की थी", "मैं किसी से बात करूंगा",
            "నిన్న మీ స్టాఫ్ తో మాట్లాడాను", "ఎవరితో మాట్లాడి చెప్తాను",
        ):
            self.assertFalse(self.turn(line, booking=False)[1].get("handoff"), line)

    def test_other_ways_of_asking_are_understood(self):
        for line in (
            "I need a real person", "give me a human", "can I talk to the owner", "I want to speak to the doctor",
            "I don't understand you connect me to a person",
            "क्या आप मुझे किसी स्टाफ से कनेक्ट कर सकते हैं", "पर्सन से कनेक्ट करो", "क्या मैं किसी इंसान से बात कर सकता हूँ",
            "మనిషి కావాలి", "ఎవరితోనైనా మాట్లాడవచ్చా", "మేనేజర్‌తో మాట్లాడాలని ఉంది",
        ):
            self.assertEqual(self.turn(line, booking=False)[1].get("handoff"), "asked for a person", line)

    def test_a_topic_in_an_indian_script_is_not_found_inside_another_word(self):
        def said(topic, line):
            return handoff_rules.says(topic, line)

        for topic, line in (("आग", "आगे बताइए"), ("आग", "आगरा से बोल रहा हूँ"), ("आग", "चिराग जी"), ("కాలు", "సకాలంలో వస్తాను")):
            self.assertFalse(said(topic, line), line)
        for topic, line in (
            ("आग", "यहाँ आग लगी है।"),
            ("शिकायत", "मेरी शिकायतें सुनिए"),
            ("शिकायत", "शिकायतों का क्या हुआ"),
            ("रिफंड", "रिफंड, जल्दी"),
            ("ఫిర్యాదు", "నా ఫిర్యాదులకు జవాబు"),
        ):
            self.assertTrue(said(topic, line), line)

    def test_an_english_topic_is_found_in_the_plural(self):
        self.assertEqual(self.turn("Do you give refunds?")[1]["handoff"], "topic: refund")


class Summary(unittest.TestCase):
    def test_words_that_mean_no_answer_are_not_an_answer(self):
        said = {"Name": "Ravi", "City": "Not given", "Class": "not specified", "Budget": "Declined", "Age": "-", "Area": "Did not say"}
        reply = json.dumps({"outcome": "x", "summary": "y", "fields": said})
        result = rules.summarize({"transcript": [], "collect": ""}, lambda *args: reply)
        self.assertEqual(result["fields"], [{"label": "Name", "value": "Ravi"}])


if __name__ == "__main__":
    unittest.main()
