import tempfile
import unittest
from pathlib import Path
from unittest import mock

import cluster
import lifecycle


class WorkerName(unittest.TestCase):
    def test_a_service_keeps_its_name_across_restarts_and_two_folders_get_two_names(self):
        names = []
        for _ in range(2):
            with tempfile.TemporaryDirectory() as folder, mock.patch.object(lifecycle, "DATA", Path(folder)):
                first = cluster.worker_id()
                self.assertEqual(cluster.worker_id(), first)
                names.append(first)
        self.assertNotEqual(names[0], names[1])


class Beating(unittest.TestCase):
    def test_a_service_that_lost_redis_itself_forgets_who_it_thought_was_away(self):
        shared = mock.Mock(missing={"other": 1.0})
        shared.beat.side_effect = OSError("redis is away")
        with self.assertRaises(OSError):
            cluster.Beat(shared, {}).once()
        self.assertEqual(shared.missing, {})


if __name__ == "__main__":
    unittest.main()
