"""What all voice services share, in Redis: the lines in use, which service runs which call, and counters.

Everything here can be rebuilt or lost without losing a finished call: running calls renew their lines and
publish themselves every few seconds, and the file journal stays the record of what is not yet reported.
"""
import json
import time

import redis

P = "vaani:"
LEASE_SECONDS = 20  # a line is free again this long after its call stops renewing it
WORKER_SECONDS = 15  # a voice service that is silent this long is gone
KEEP_SECONDS = 90 * 24 * 3600

# Takes a line only if every limit allows it, as one step, so two calls cannot both get the last one.
TAKE = """
local all, org, mine, starts, today = KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5]
local now, expires, session = tonumber(ARGV[1]), tonumber(ARGV[2]), ARGV[3]
for _, key in ipairs({all, org, mine}) do redis.call('ZREMRANGEBYSCORE', key, '-inf', now) end
if redis.call('ZSCORE', all, session) then return 'duplicate' end
if redis.call('ZCARD', org) >= tonumber(ARGV[5]) then return 'business' end
if redis.call('ZCARD', all) >= tonumber(ARGV[4]) then return 'total' end
if redis.call('ZCARD', mine) >= tonumber(ARGV[6]) then return 'worker' end
if tonumber(redis.call('GET', starts) or '0') >= tonumber(ARGV[7]) then return 'rate' end
if tonumber(redis.call('GET', today) or '0') >= tonumber(ARGV[8]) then return 'day' end
if redis.call('INCR', today) == 1 then redis.call('EXPIRE', today, 172800) end
if redis.call('INCR', starts) == 1 then redis.call('EXPIRE', starts, 60) end
for _, key in ipairs({all, org, mine}) do redis.call('ZADD', key, expires, session) end
return 'ok'
"""


class Shared:
    def __init__(self, url, worker_id, worker_url, max_calls):
        # Short timeouts: when Redis is away, say so quickly instead of making a caller wait.
        self.redis = redis.Redis.from_url(url, decode_responses=True, socket_timeout=2, socket_connect_timeout=2)
        self.id, self.url, self.max_calls = worker_id, worker_url, max_calls
        self.lease_seconds, self.worker_seconds = LEASE_SECONDS, WORKER_SECONDS
        # A silent service may only have lost Redis for a moment. It must stay silent this much longer
        # before its calls are taken over. missing: service -> when it was first noticed to be away.
        self.grace_seconds, self.missing = WORKER_SECONDS, {}
        self._take = self.redis.register_script(TAKE)

    def ping(self):
        try:
            return bool(self.redis.ping())
        except redis.RedisError:
            return False

    # Lines

    def _lines(self, workspace):
        return [f"{P}lease:all", f"{P}lease:org:{workspace}", f"{P}lease:worker:{self.id}"]

    def take(self, session, workspace, total, org, rate, per_day=100):
        """'ok', or which limit refused: 'business', 'total', 'worker', 'rate', 'day', 'duplicate'.

        per_day counts every attempt, also calls that never connect and so cost a business no minutes.
        """
        now = time.time()
        day = time.strftime("%Y%m%d", time.gmtime(now + 19800))  # midnight in India
        return self._take(
            keys=[*self._lines(workspace), f"{P}starts:{workspace}", f"{P}starts:{workspace}:{day}"],
            args=[now, now + self.lease_seconds, session, total, org, self.max_calls, rate, per_day],
        )

    def renew(self, calls):
        """For the calls running here, as (session, workspace)."""
        expires = time.time() + self.lease_seconds
        with self.redis.pipeline() as pipe:
            for session, workspace in calls:
                for key in self._lines(workspace):
                    pipe.zadd(key, {session: expires})
            pipe.execute()

    def release(self, session, workspace):
        with self.redis.pipeline() as pipe:
            for key in self._lines(workspace):
                pipe.zrem(key, session)
            pipe.execute()

    def lines_in_use(self):
        return self.redis.zcount(f"{P}lease:all", time.time(), "+inf")

    # Voice services

    def beat(self, active):
        record = {"id": self.id, "url": self.url, "max": self.max_calls, "active": active}
        with self.redis.pipeline() as pipe:
            pipe.set(f"{P}worker:{self.id}", json.dumps(record), px=int(self.worker_seconds * 1000))
            pipe.sadd(f"{P}workers", self.id)
            pipe.execute()

    def leave(self):
        self.redis.delete(f"{P}worker:{self.id}")
        self.redis.srem(f"{P}workers", self.id)

    def workers(self):
        ids = sorted(self.redis.smembers(f"{P}workers"))
        found = self.redis.mget([f"{P}worker:{i}" for i in ids]) if ids else []
        gone = [i for i, record in zip(ids, found, strict=True) if record is None]
        if gone:
            self.redis.srem(f"{P}workers", *gone)
        return [json.loads(record) for record in found if record]

    def worker(self, worker_id):
        record = self.redis.get(f"{P}worker:{worker_id}")
        return json.loads(record) if record else None

    # Calls

    def publish(self, records):
        """Copies of the calls this service has not finished reporting."""
        with self.redis.pipeline() as pipe:
            for record in records:
                session = record["sessionId"]
                pipe.set(f"{P}call:{session}", json.dumps({"worker": self.id, "record": record}), ex=KEEP_SECONDS)
                # The first to publish a call ran it and has its files. Taking the call over does not move them.
                pipe.set(f"{P}owner:{session}", self.id, ex=KEEP_SECONDS, nx=True)
                pipe.expire(f"{P}owner:{session}", KEEP_SECONDS)
                pipe.sadd(f"{P}calls:open", session)
            pipe.execute()

    def forget(self, sessions):
        with self.redis.pipeline() as pipe:
            for session in sessions:
                pipe.delete(f"{P}call:{session}")
                pipe.srem(f"{P}calls:open", session)
            pipe.execute()

    def owner(self, session):
        """Which voice service ran the call, and so has its files."""
        return self.redis.get(f"{P}owner:{session}")

    def orphans(self, keep=lambda record: None):
        """Takes over the calls of services that are gone and returns their last records, each only once.

        keep(record) must put a record somewhere safe. Only then is the call marked as ours.
        """
        taken, now = [], time.monotonic()
        for worker in list(self.missing):
            if self.redis.exists(f"{P}worker:{worker}"):
                self.missing.pop(worker, None)  # the heartbeat and an offer can both be here
        for session in self.redis.smembers(f"{P}calls:open"):
            stored = self.redis.get(f"{P}call:{session}")
            if not stored:
                self.redis.srem(f"{P}calls:open", session)
                continue
            call = json.loads(stored)
            if call["worker"] == self.id or self.redis.exists(f"{P}worker:{call['worker']}"):
                continue
            if now - self.missing.setdefault(call["worker"], now) < self.grace_seconds:
                continue
            # The first to claim it wins.
            if self.redis.set(f"{P}adopted:{session}", self.id, nx=True, ex=60):
                try:
                    keep(call["record"])
                except Exception:
                    self.redis.delete(f"{P}adopted:{session}")  # so that it is tried again
                    raise
                self.publish([call["record"]])
                taken.append(call["record"])
        return taken

    def retire(self, worker_id):
        """For a service that is gone for good: stops waiting for its files. Returns how many calls it had."""
        if self.redis.exists(f"{P}worker:{worker_id}"):
            raise ValueError(f"{worker_id} is running; stop it first")
        keys = [key for key in self.redis.scan_iter(f"{P}owner:*", count=500) if self.redis.get(key) == worker_id]
        if keys:
            self.redis.delete(*keys)
        self.redis.srem(f"{P}workers", worker_id)
        return len(keys)

    # Totals for monitoring

    def count(self, added):
        with self.redis.pipeline() as pipe:
            for name, value in added.items():
                pipe.hincrbyfloat(f"{P}metrics", name, value)
            pipe.execute()

    def totals(self):
        return {name: value.removesuffix(".0") for name, value in self.redis.hgetall(f"{P}metrics").items()}

    # Recordings

    def mark_deleted(self, session):
        """So a service that was away cannot upload a recording that has since been deleted."""
        self.redis.set(f"{P}deleted:{session}", "1", ex=KEEP_SECONDS)

    def is_deleted(self, session):
        return bool(self.redis.exists(f"{P}deleted:{session}"))
