import asyncio
import contextlib
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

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


if __name__ == "__main__":
    unittest.main()
