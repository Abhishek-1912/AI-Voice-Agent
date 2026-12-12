import tempfile
import unittest
from pathlib import Path

from journal import Journal


def record(session="a" * 36, **changes):
    return {"sessionId": session, "workspaceId": 1, "callId": 2, "state": "ACTIVE", "reason": "", "connected": True,
            "startedAt": "2026-12-12T10:00:00+00:00", "seconds": 12, "lines": [], "slot": None, "ended": False, **changes}


class JournalTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.sent = []
        self.answer = 200

    def send(self, event):
        self.sent.append(event)
        return self.answer

    def journal(self):
        return Journal(self.folder, self.send)

    def test_ended_call_is_kept_until_the_app_accepts_it(self):
        journal = self.journal()
        journal.save(record(ended=True, state="COMPLETED"))
        self.answer = 503
        journal.deliver()
        self.assertEqual(len(list(self.folder.glob("*.json"))), 1)
        self.answer = 200
        self.journal().deliver()  # a new process still has it
        self.assertEqual(list(self.folder.glob("*.json")), [])
        self.assertEqual([e["type"] for e in self.sent], ["ended", "ended"])

    def test_network_error_keeps_the_call(self):
        journal = Journal(self.folder, lambda event: (_ for _ in ()).throw(OSError("down")))
        journal.save(record(ended=True))
        journal.deliver()
        self.assertEqual(len(list(self.folder.glob("*.json"))), 1)

    def test_start_is_reported_once(self):
        journal = self.journal()
        journal.save(record())
        journal.deliver()
        journal.deliver()
        self.assertEqual([e["type"] for e in self.sent], ["started"])

    def test_checkpoint_after_start_report_does_not_report_again(self):
        journal = self.journal()
        journal.save(record())
        journal.deliver()
        journal.save(record(seconds=20))
        journal.deliver()
        self.assertEqual(len(self.sent), 1)

    def test_call_interrupted_by_a_restart_is_reported_as_failed_with_its_duration(self):
        self.journal().save(record(seconds=47))
        journal = self.journal()
        journal.recover()
        journal.deliver()
        self.assertEqual((self.sent[0]["type"], self.sent[0]["state"], self.sent[0]["seconds"]), ("ended", "FAILED", 47))

    def test_unknown_call_is_dropped(self):
        journal = self.journal()
        journal.save(record(ended=True))
        self.answer = 404
        journal.deliver()
        self.assertEqual(list(self.folder.glob("*.json")), [])


if __name__ == "__main__":
    unittest.main()
