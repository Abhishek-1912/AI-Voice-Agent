"""One small file per call, kept until the app has saved the call.

The voice service is the only one that knows when a call really started and ended. Writing it to disk
means a closed browser, a stopped app or a restart of this service cannot lose a call or its minutes.
"""
import json
import os
import threading
from pathlib import Path


class Journal:
    def __init__(self, folder, send):
        self.folder = Path(folder)
        self.send = send  # send(event) -> HTTP status
        self.lock = threading.Lock()

    def path(self, session_id):
        return self.folder / f"{session_id}.json"

    def read(self, path):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def write(self, record):
        self.folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = self.path(record["sessionId"])
        temporary = path.with_suffix(".tmp")
        with open(temporary, "w", encoding="utf-8", opener=lambda name, flags: os.open(name, flags, 0o600)) as file:
            json.dump(record, file, ensure_ascii=False)
        os.replace(temporary, path)

    def save(self, record):
        with self.lock:
            old = self.read(self.path(record["sessionId"]))
            self.write({**record, "startReported": bool(old and old.get("startReported"))})

    def records(self):
        with self.lock:
            return [record for path in sorted(self.folder.glob("*.json")) if (record := self.read(path))]

    def delete(self, session_id):
        with self.lock:
            self.path(session_id).unlink(missing_ok=True)

    def recover(self):
        """Run once at start-up: calls that were in progress when the service stopped have failed."""
        with self.lock:
            for path in self.folder.glob("*.json"):
                record = self.read(path)
                if record and not record["ended"]:
                    self.write({**record, "ended": True, "state": "FAILED", "reason": "voice service restarted"})

    def deliver(self):
        """Tells the app about started and ended calls. Anything it does not accept is tried again later."""
        for path in sorted(self.folder.glob("*.json")):
            record = self.read(path)
            if not record:
                continue
            ended = record["ended"]
            if not ended and (record.get("startReported") or not record["connected"]):
                continue
            event = {k: v for k, v in record.items() if k not in ("ended", "connected", "startReported")}
            try:
                status = self.send({**event, "type": "ended" if ended else "started"})
            except Exception as error:
                print("could not reach the app:", error)
                continue
            with self.lock:
                current = self.read(path)
                if not current:
                    continue
                if status in (404, 410) or (ended and 200 <= status < 300):
                    path.unlink(missing_ok=True)
                elif not ended and 200 <= status < 300:
                    self.write({**current, "startReported": True})
