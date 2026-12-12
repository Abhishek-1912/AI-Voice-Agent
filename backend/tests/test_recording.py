import os
import tempfile
import time
import unittest
import wave
from pathlib import Path
from unittest import mock

import lifecycle

SECOND = b"\x01\x00" * 16000


class Recording(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patch = mock.patch.object(lifecycle, "RECORDINGS", Path(folder.name))
        patch.start()
        self.addCleanup(patch.stop)
        self.folder = Path(folder.name)

    def seconds(self, name):
        with wave.open(str(self.folder / name)) as file:
            return file.getnframes() / file.getframerate()

    def test_pieces_become_one_recording_when_the_call_ends(self):
        lifecycle.add_audio("one", SECOND, 16000, 1)
        lifecycle.add_audio("one", SECOND, 16000, 1)
        self.assertEqual(list(self.folder.glob("*.wav")), [])  # not playable or uploaded while it is being written
        lifecycle.close_recording("one")
        lifecycle.close_recording("one")
        self.assertEqual(self.seconds("one.wav"), 2)
        self.assertEqual([p.name for p in self.folder.iterdir()], ["one.wav"])

    def test_what_a_stopped_service_left_behind_is_recovered_but_a_running_call_is_left_alone(self):
        lifecycle.add_audio("dead", SECOND, 16000, 1)
        lifecycle.add_audio("live", SECOND, 16000, 1)
        lifecycle.add_audio("fresh", SECOND, 16000, 1)
        for path in self.folder.glob("[dl]*.pcm"):
            os.utime(path, (time.time() - 60, time.time() - 60))
        lifecycle.recover_recordings(running={"live"})
        self.assertFalse((self.folder / "fresh.wav").exists())  # something may still be writing it
        self.assertEqual(self.seconds("dead.wav"), 1)
        self.assertFalse((self.folder / "live.wav").exists())

    def test_an_unfinished_recording_is_deleted_with_its_call_and_when_it_is_old(self):
        lifecycle.add_audio("gone", SECOND, 16000, 1)
        self.assertTrue(any(path.exists() for path in lifecycle.local_copies("gone")))
        for path in lifecycle.local_copies("gone"):
            path.unlink(missing_ok=True)
        self.assertEqual(list(self.folder.iterdir()), [])
        lifecycle.add_audio("old", SECOND, 16000, 1)
        long_ago = time.time() - lifecycle.KEEP_SECONDS - 60
        for path in self.folder.iterdir():
            os.utime(path, (long_ago, long_ago))
        lifecycle.delete_old_recordings()
        self.assertEqual(list(self.folder.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
