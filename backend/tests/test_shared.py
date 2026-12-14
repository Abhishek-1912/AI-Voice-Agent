import time
import unittest

from shared import Shared
from tests.redis_server import RedisServer


class SharedState(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = RedisServer()

    @classmethod
    def tearDownClass(cls):
        cls.server.remove()

    def setUp(self):
        self.one = Shared(self.server.url, "one", "http://one", max_calls=3)
        self.two = Shared(self.server.url, "two", "http://two", max_calls=3)
        self.one.redis.flushall()

    def take(self, worker, session, business=1, total=4, org=2, rate=100, per_day=100):
        return worker.take(session, business, total=total, org=org, rate=rate, per_day=per_day)

    def test_attempts_in_a_day_are_counted_even_when_nothing_connects(self):
        for name in ("a", "b"):
            self.assertEqual(self.take(self.one, name, per_day=2), "ok")
            self.one.release(name, 1)
        self.assertEqual(self.take(self.two, "c", per_day=2), "day")
        self.assertEqual(self.take(self.two, "d", business=2, per_day=2), "ok")

    def test_business_limit_is_shared_between_workers(self):
        self.assertEqual(self.take(self.one, "a"), "ok")
        self.assertEqual(self.take(self.two, "b"), "ok")
        self.assertEqual(self.take(self.one, "c"), "business")
        self.assertEqual(self.take(self.two, "d", business=2), "ok")

    def test_total_and_worker_limits(self):
        for i, name in enumerate("abc"):
            self.assertEqual(self.take(self.one, name, business=i), "ok")
        self.assertEqual(self.take(self.one, "d", business=9), "worker")
        self.assertEqual(self.take(self.two, "e", business=10), "ok")
        self.assertEqual(self.take(self.two, "f", business=11), "total")

    def test_one_session_takes_one_line_and_release_gives_it_back(self):
        self.assertEqual(self.take(self.one, "a", org=1), "ok")
        self.assertEqual(self.take(self.two, "a", org=1), "duplicate")
        self.one.release("a", 1)
        self.assertEqual(self.take(self.two, "b", org=1), "ok")

    def test_an_abandoned_line_expires_and_a_live_one_is_renewed(self):
        self.one.lease_seconds = self.two.lease_seconds = 0.3
        self.take(self.one, "dead", org=2)
        self.take(self.one, "live", org=2)
        for _ in range(4):
            time.sleep(0.1)
            self.one.renew([("live", 1)])
        self.assertEqual(self.take(self.two, "new", org=2), "ok")
        self.assertEqual(self.take(self.two, "more", org=2), "business")

    def test_renewing_restores_lines_after_redis_loses_them(self):
        self.take(self.one, "a", org=1)
        self.one.redis.flushall()
        self.one.renew([("a", 1)])
        self.assertEqual(self.take(self.two, "b", org=1), "business")

    def test_call_starts_are_limited_per_business(self):
        for name in "ab":
            self.assertEqual(self.take(self.one, name, rate=2, org=10), "ok")
            self.one.release(name, 1)
        self.assertEqual(self.take(self.one, "c", rate=2, org=10), "rate")
        self.assertEqual(self.take(self.one, "d", business=2, rate=2, org=10), "ok")

    def test_workers_are_listed_while_they_beat(self):
        self.one.beat(active=2)
        self.two.beat(active=0)
        self.assertEqual({(w["id"], w["active"]) for w in self.one.workers()}, {("one", 2), ("two", 0)})
        self.one.redis.delete("vaani:worker:two")
        self.assertEqual([w["id"] for w in self.one.workers()], ["one"])

    def test_the_calls_of_a_dead_worker_are_taken_over_once(self):
        record = {"sessionId": "a", "ended": False, "seconds": 40}
        self.one.beat(active=1)
        self.one.publish([record])
        self.assertEqual(self.one.owner("a"), "one")
        self.assertEqual(self.two.orphans(), [])
        self.one.redis.delete("vaani:worker:one")
        self.two.grace_seconds = 0
        self.assertEqual(self.two.orphans(), [record])
        self.assertEqual(self.two.orphans(), [])
        self.assertEqual(self.two.owner("a"), "one")  # the files are still where the call ran

    def test_a_call_that_could_not_be_saved_is_taken_over_again(self):
        record = {"sessionId": "a", "ended": False}
        self.one.publish([record])
        self.two.grace_seconds = 0

        def full_disk(record):
            raise OSError("no space")

        with self.assertRaises(OSError):
            self.two.orphans(full_disk)
        kept = []
        self.assertEqual(self.two.orphans(kept.append), [record])
        self.assertEqual(kept, [record])

    def test_a_service_that_is_gone_for_good_can_be_retired(self):
        self.one.beat(active=0)
        self.one.publish([{"sessionId": "a", "ended": True}])
        self.two.publish([{"sessionId": "b", "ended": True}])
        with self.assertRaises(ValueError):
            self.two.retire("one")  # it is alive
        self.one.redis.delete("vaani:worker:one")
        self.assertEqual(self.two.retire("one"), 1)
        self.assertIsNone(self.two.owner("a"))
        self.assertEqual(self.two.owner("b"), "two")

    def test_a_silent_service_is_only_taken_over_after_staying_silent(self):
        record = {"sessionId": "a", "ended": False}
        self.one.publish([record])
        self.two.grace_seconds = 0.3
        self.assertEqual(self.two.orphans(), [])  # just noticed: it may only have lost Redis for a moment
        time.sleep(0.35)
        self.one.beat(active=1)  # it is back
        self.assertEqual(self.two.orphans(), [])
        self.one.redis.delete("vaani:worker:one")
        self.assertEqual(self.two.orphans(), [])  # the wait starts again
        time.sleep(0.35)
        self.assertEqual(self.two.orphans(), [record])

    def test_a_reported_call_is_forgotten_but_not_its_worker(self):
        self.one.publish([{"sessionId": "a", "ended": True}])
        self.one.forget(["a"])
        self.assertEqual(self.two.orphans(), [])
        self.assertEqual(self.two.owner("a"), "one")

    def test_a_deleted_recording_stays_deleted(self):
        self.assertFalse(self.one.is_deleted("a"))
        self.one.mark_deleted("a")
        self.assertTrue(self.two.is_deleted("a"))


if __name__ == "__main__":
    unittest.main()
