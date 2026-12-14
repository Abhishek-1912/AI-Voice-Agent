"""This voice service among the others: its name, telling Redis what it runs, and passing requests to the owner."""
import asyncio
import json
import socket
import urllib.error
import urllib.request
import uuid

import config
import lifecycle
from logs import event
from shared import LEASE_SECONDS, WORKER_SECONDS, Shared

BEAT_SECONDS = config.number("BEAT_SECONDS", 3)


def worker_id():
    """The same after a restart, because the files of earlier calls are still in this service's folder."""
    if config.read_env("WORKER_ID"):
        return config.read_env("WORKER_ID")
    path = lifecycle.DATA / "worker-id"
    if not path.exists():
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        path.write_text(uuid.uuid4().hex[:12])
    return path.read_text().strip()


def connect(host, port, max_calls):
    reachable = socket.gethostname() if host == "0.0.0.0" else host
    shared = Shared(
        config.read_env("REDIS_URL") or "redis://127.0.0.1:6379/0",
        worker_id(),
        config.read_env("WORKER_URL") or f"http://{reachable}:{port}",
        max_calls,
    )
    shared.lease_seconds = config.number("LEASE_SECONDS", LEASE_SECONDS)
    shared.worker_seconds = config.number("WORKER_SECONDS", WORKER_SECONDS)
    shared.grace_seconds = shared.worker_seconds
    return shared


class Beat:
    """Every few seconds: I am alive, these are my calls, and are there calls nobody is looking after?"""

    def __init__(self, shared, calls):
        self.shared, self.calls = shared, calls
        self.published = set()
        self.healthy = True

    def once(self):
        try:
            self._once()
        except Exception:
            # Having lost Redis, this service knows nothing about how long others have been away.
            self.shared.missing.clear()
            raise

    def _once(self):
        running = [c for c in list(self.calls.values()) if not c["done"]]
        self.shared.beat(len(running))
        self.shared.renew([(c["sessionId"], c["workspaceId"]) for c in running])
        # One that ended while we were renewing must not keep its line.
        for call in running:
            if call["done"]:
                self.shared.release(call["sessionId"], call["workspaceId"])
        records = lifecycle.journal.records()
        self.shared.publish(records)
        now = {record["sessionId"] for record in records}
        self.shared.forget(self.published - now)
        self.published = now
        def keep(record):
            if not record["ended"]:
                record = {**record, "ended": True, "state": "FAILED", "reason": "voice worker lost"}
            lifecycle.journal.write(record)
            self.published.add(record["sessionId"])
            lifecycle.news.set()

        for record in self.shared.orphans(keep):
            event("call.adopted", callId=record["callId"], workspaceId=record["workspaceId"])

    async def run(self):
        while True:
            await asyncio.sleep(BEAT_SECONDS)
            try:
                await asyncio.to_thread(self.once)
                self.healthy = True
            except Exception as error:
                if self.healthy:
                    event("heartbeat.failed", "ERROR", error=type(error).__name__)
                self.healthy = False


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


_opener = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=config.TLS))


def forward(url, path, method="GET", body=None, headers=None):
    """Asks another voice service. Returns (status, content, headers); raises OSError if it cannot be reached."""
    request = urllib.request.Request(
        url + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-Voice-Secret": config.service_secret(), "X-Voice-Hop": "1", **(headers or {})},
    )
    try:
        with _opener.open(request, timeout=60) as response:
            return response.status, response.read(), response.headers
    except urllib.error.HTTPError as error:
        return error.code, error.read(), error.headers
