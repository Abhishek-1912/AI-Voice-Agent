import asyncio
import contextlib
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

import ice
import lifecycle
import live


class Reports(unittest.TestCase):
    def test_a_slow_upload_does_not_hold_up_call_reports(self):
        """The website knows a call has connected only from its report, so reports must keep flowing."""
        release, delivered = threading.Event(), []

        async def watch():
            task = asyncio.create_task(live.report())
            for _ in range(8):
                await asyncio.sleep(0.05)
                lifecycle.news.set()
            seen = len(delivered)
            release.set()
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
            return seen

        with (
            mock.patch.object(live.storage, "enabled", return_value=True),
            mock.patch.object(live, "upload_recordings", lambda: release.wait(3)),
            mock.patch.object(lifecycle.journal, "deliver", lambda: delivered.append(1)),
            mock.patch.object(lifecycle, "send_to_app", return_value=200),
            mock.patch.object(lifecycle, "recover_recordings"),
            mock.patch.object(lifecycle, "delete_old_recordings"),
            mock.patch.object(lifecycle, "news", asyncio.Event()),
        ):
            self.assertGreater(asyncio.run(watch()), 3)


class DeletingWhileUploading(unittest.TestCase):
    def test_a_recording_on_its_way_to_storage_is_not_reported_deleted(self):
        session = "00000000-0000-0000-0000-000000000001"
        stored, deleted, answers = set(), set(), []

        def delete():
            try:
                return asyncio.run(live.delete_recording(session, x_voice_hop="1"))
            except HTTPException as error:
                return error.status_code

        def upload(path, session_id):
            answers.append(delete())  # the person deletes the call while the file is going up
            stored.add(session_id)

        def remove(session_id):
            had = session_id in stored
            stored.discard(session_id)
            return had

        shared = mock.Mock()
        shared.is_deleted.side_effect = lambda s: s in deleted
        shared.mark_deleted.side_effect = deleted.add
        with (
            tempfile.TemporaryDirectory() as folder,
            mock.patch.object(lifecycle, "RECORDINGS", Path(folder)),
            mock.patch.object(lifecycle.journal, "delete"),
            mock.patch.object(live, "shared", shared),
            mock.patch.object(live.storage, "enabled", return_value=True),
            mock.patch.object(live.storage, "upload", upload),
            mock.patch.object(live.storage, "delete", remove),
        ):
            (Path(folder) / f"{session}.wav").write_bytes(b"sound")
            live.upload_recordings()
            self.assertEqual(answers, [503])  # not yet: ask again
            self.assertEqual(delete(), {"deleted": True})
        self.assertEqual(stored, set())


class AnotherServiceIsSilent(unittest.TestCase):
    def test_stopping_its_call_says_try_again_not_unknown(self):
        """"Unknown" makes the website cancel the call, and its minutes are then lost."""
        shared = mock.Mock(id="here")
        shared.owner.return_value = "there"
        shared.worker.return_value = None
        with mock.patch.object(live, "shared", shared), self.assertRaises(HTTPException) as refused:
            asyncio.run(live.stop("00000000-0000-0000-0000-000000000002", x_voice_hop=""))
        self.assertEqual(refused.exception.status_code, 503)


class AnErrorAfterTakingALine(unittest.TestCase):
    def test_the_line_is_given_back(self):
        session = "00000000-0000-0000-0000-000000000003"
        body = live.Offer(
            sdp="x", type="offer", sessionId=session, workspaceId=1, callId=1, maxConcurrent=1, maxSeconds=60,
            agent={"schema": 1, "name": "a", "language": "English", "greeting": "hi", "instructions": "help"},
            business={"name": "b"},
        )
        shared = mock.Mock()
        shared.take.return_value = "ok"

        async def start():
            with self.assertRaises(RuntimeError):
                await live.accept(body)

        with (
            tempfile.TemporaryDirectory() as folder,
            mock.patch.object(lifecycle.journal, "folder", Path(folder)),
            mock.patch.object(lifecycle, "news", asyncio.Event()),
            mock.patch.object(live, "shared", shared),
            mock.patch.object(live.ice, "servers", side_effect=RuntimeError("bad setting")),
            mock.patch.dict(live.calls, clear=True),
        ):
            asyncio.run(start())
            self.assertTrue(live.calls[session]["done"])
        shared.release.assert_called_once_with(session, 1)


class Settings(unittest.TestCase):
    def test_a_turn_lifetime_that_is_not_a_number_stops_the_start(self):
        with mock.patch.dict("os.environ", {"TURN_TTL_SECONDS": "1h"}):
            self.assertIn("TURN_TTL_SECONDS must be a number of seconds above zero", ice.problems())

    def test_several_services_need_shared_recording_storage(self):
        others = [{"id": "here"}, {"id": "there"}]
        self.assertTrue(live.storage_missing(others, "here", stored=False, allowed=False))
        self.assertFalse(live.storage_missing(others, "here", stored=True, allowed=False))
        self.assertFalse(live.storage_missing(others, "here", stored=False, allowed=True))
        self.assertFalse(live.storage_missing([{"id": "here"}], "here", stored=False, allowed=False))


class RedisNeedsAPassword(unittest.TestCase):
    def refused(self, url):
        with mock.patch.dict("os.environ", {"REDIS_URL": url}):
            return "REDIS_URL needs a password when Redis is on another machine" in live.problems()

    def test_only_a_redis_on_this_machine_may_be_open(self):
        self.assertTrue(self.refused("redis://redis:6379/0"))
        self.assertTrue(self.refused("redis://default@10.0.0.5:6379/0"))
        for url in ("redis://127.0.0.1:6379/0", "redis://localhost:6379/0", "redis://[::1]:6379/0", "redis://:s3cret@redis:6379/0"):
            self.assertFalse(self.refused(url), url)


if __name__ == "__main__":
    unittest.main()
