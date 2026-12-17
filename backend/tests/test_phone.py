import base64
import hashlib
import hmac
import json
import os
import unittest
from unittest import mock

from pipecat.frames.frames import StartFrame

import phone

SETTINGS = {"PLIVO_AUTH_TOKEN": "test-token", "PLIVO_STREAM_URL": "wss://voice.example.com/plivo/stream/"}


def sign(text):
    return base64.b64encode(hmac.new(b"test-token", text.encode(), hashlib.sha256).digest()).decode()


@mock.patch.dict(os.environ, SETTINGS)
class PhoneTests(unittest.TestCase):
    def test_an_address_is_new_each_time_and_is_under_the_public_one(self):
        (first, url), (second, _) = phone.address(), phone.address()
        self.assertNotEqual(first, second)
        self.assertEqual(url, f"wss://voice.example.com/plivo/stream/{first}")

    def test_only_a_signature_of_this_address_and_number_is_accepted(self):
        good = sign("wss://voice.example.com/plivo/stream/abc.77")
        self.assertTrue(phone.signed("abc", "77", good))
        self.assertTrue(phone.signed("abc", "77", f"old-one,{good}"))
        for token, nonce, signature in [("abd", "77", good), ("abc", "78", good), ("abc", "77", ""), ("abc", "", good)]:
            self.assertFalse(phone.signed(token, nonce, signature))

    def test_without_both_settings_nothing_is_accepted(self):
        with mock.patch.dict(os.environ, {"PLIVO_AUTH_TOKEN": ""}):
            self.assertFalse(phone.enabled())
            self.assertFalse(phone.signed("abc", "77", sign("wss://voice.example.com/plivo/stream/abc.77")))

    def test_a_public_address_must_be_encrypted(self):
        self.assertEqual(phone.problems(), [])
        with mock.patch.dict(os.environ, {"PLIVO_STREAM_URL": "ws://voice.example.com/plivo/stream"}):
            self.assertEqual(len(phone.problems()), 1)


@mock.patch.dict(os.environ, SETTINGS)
class AudioTests(unittest.IsolatedAsyncioTestCase):
    async def test_8_khz_phone_audio_reaches_the_pipeline_at_its_own_rate(self):
        serializer = phone.transport(mock.MagicMock(), "s1")._params.serializer
        await serializer.setup(StartFrame(audio_in_sample_rate=16000))
        second = base64.b64encode(b"\xff" * 8000).decode()
        frame = await serializer.deserialize(json.dumps({"event": "media", "media": {"payload": second}}))
        self.assertEqual(frame.sample_rate, 16000)
        # A second of sound stays about a second: two bytes a sample, less what the resampler still holds.
        self.assertGreater(len(frame.audio), 30000)
        self.assertLessEqual(len(frame.audio), 32000)


if __name__ == "__main__":
    unittest.main()
