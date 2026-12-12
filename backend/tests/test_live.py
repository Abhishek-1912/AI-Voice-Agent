import asyncio
import contextlib
import threading
import unittest
from unittest import mock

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


if __name__ == "__main__":
    unittest.main()
