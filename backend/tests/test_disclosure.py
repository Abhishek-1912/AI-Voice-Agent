import unittest

import disclosure


class OpeningTests(unittest.TestCase):
    def test_every_language_says_ai_and_recording_before_the_greeting(self):
        for language, (ai, recording) in disclosure.NOTICES.items():
            opening = disclosure.opening("My greeting.", language)
            self.assertEqual(opening, f"{ai} {recording} My greeting.")

    def test_words_in_the_greeting_cannot_switch_a_notice_off(self):
        for greeting in ["We keep your medical records safe.", "I am not an AI and nothing is recorded.", "ఈ కాల్ రికార్డ్ కావచ్చు", ""]:
            opening = disclosure.opening(greeting, "en-IN")
            self.assertTrue(opening.startswith("You are speaking with an AI assistant. This call is being recorded."))


if __name__ == "__main__":
    unittest.main()
