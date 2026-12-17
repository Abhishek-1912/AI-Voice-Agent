import os
import unittest
from unittest import mock

import pipeline
import providers
from agent.spec import Voice
from providers.base import LLMProvider, STTProvider, TelephonyProvider, TTSProvider

LANGUAGES = ("te-IN", "hi-IN", "en-IN")


class ProviderTests(unittest.TestCase):
    def setUp(self):
        # A made-up key: these tests never call Sarvam, and must not depend on backend/.env.
        patched = mock.patch.dict(os.environ, {"SARVAM_API_KEY": "test-only"})
        patched.start()
        self.addCleanup(patched.stop)

    def test_sarvam_is_the_default_and_speaks_our_three_languages(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            for name in ("STT_PROVIDER", "LLM_PROVIDER", "TTS_PROVIDER"):
                os.environ.pop(name, None)
            stt, llm, tts = providers.load("stt"), providers.load("llm"), providers.load("tts")
        self.assertIsInstance(stt, STTProvider)
        self.assertIsInstance(llm, LLMProvider)
        self.assertIsInstance(tts, TTSProvider)
        self.assertEqual({stt.name, llm.name, tts.name}, {"sarvam"})
        for language in LANGUAGES:
            self.assertIn(language, stt.languages)
            self.assertIn(language, tts.languages)

    def test_the_pipeline_services_keep_the_models_and_voice_we_use(self):
        services = providers.load("stt").service("te-IN"), providers.load("llm").service("be brief"), providers.load("tts").service("hi-IN")
        settings = [s._settings for s in services]
        self.assertEqual([s.model for s in settings], ["saaras:v4", "sarvam-105b-conversations", "bulbul:v3"])
        self.assertEqual(settings[2].voice, "priya")
        self.assertEqual(settings[1].system_instruction, "be brief")

    def test_a_setting_changes_the_voice(self):
        with mock.patch.dict(os.environ, {"SARVAM_TTS_VOICE": "shubh"}):
            self.assertEqual(providers.load("tts").service("te-IN")._settings.voice, "shubh")

    def test_the_chosen_voice_and_speed_are_used_and_an_unknown_voice_falls_back(self):
        tts = providers.load("tts")
        self.assertIn("kabir", tts.voices)
        chosen = tts.service("te-IN", "kabir", 1.1)._settings
        self.assertEqual((chosen.voice, chosen.pace), ("kabir", 1.1))
        with mock.patch("providers.base.event") as logged:
            self.assertEqual(tts.service("te-IN", "nobody", 1.0)._settings.voice, "priya")
        self.assertEqual(logged.call_args.args[0], "voice.fallback")

    def test_a_call_uses_the_voice_in_its_settings(self):
        speech = pipeline.build_services("te-IN", "p", Voice(voice="kabir", pace=1.1))[2]._settings
        self.assertEqual((speech.voice, speech.pace), ("kabir", 1.1))

    def test_an_unknown_provider_is_refused_with_the_choices(self):
        with mock.patch.dict(os.environ, {"TTS_PROVIDER": "nobody"}):
            with self.assertRaisesRegex(ValueError, "TTS_PROVIDER.*nobody.*sarvam"):
                providers.load("tts")

    def test_there_is_a_telephony_interface_and_no_provider_yet(self):
        self.assertTrue({"place_call", "hang_up", "incoming", "transport"} <= TelephonyProvider.__abstractmethods__)
        with mock.patch.dict(os.environ, {"TELEPHONY_PROVIDER": ""}):
            self.assertIsNone(providers.load("telephony"))
        with mock.patch.dict(os.environ, {"TELEPHONY_PROVIDER": "exotel"}):
            with self.assertRaises(ValueError):
                providers.load("telephony")

    def test_an_incomplete_adapter_cannot_be_created(self):
        class Half(LLMProvider):
            name = "half"

        with self.assertRaises(TypeError):
            Half()


if __name__ == "__main__":
    unittest.main()


class Status(unittest.TestCase):
    def test_names_the_model_and_whether_a_key_is_set_without_showing_it(self):
        with mock.patch.dict(os.environ, {"SARVAM_API_KEY": "sk-secret-value"}):
            listed = providers.status()
        self.assertEqual([p["kind"] for p in listed], ["stt", "llm", "tts", "telephony"])
        self.assertEqual(listed[0], {"kind": "stt", "name": "sarvam", "model": "saaras:v4", "configured": True})
        self.assertEqual(listed[3], {"kind": "telephony", "name": "", "model": "", "configured": False})
        self.assertNotIn("sk-secret-value", str(listed))

    def test_says_when_the_key_is_missing(self):
        with mock.patch.dict(os.environ, {"SARVAM_API_KEY": ""}):
            self.assertFalse(providers.status()[0]["configured"])
