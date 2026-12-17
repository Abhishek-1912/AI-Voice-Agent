"""Live voice calls for the app: the browser talks to the AI, no buttons, and can interrupt it.

Only our app server may call the /live endpoints (shared secret). The audio itself goes browser <-> here.
This service decides when a call started and ended, and reports it to the app (see journal.py).
Run:  .venv/bin/python live.py
"""
import asyncio
import contextlib
import hmac
import re
import time
import urllib.parse
from datetime import datetime

import uvicorn
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, WebSocket
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from pipecat.transports.smallwebrtc.connection import IceServer
from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequest, SmallWebRTCRequestHandler
from pydantic import BaseModel, Field
from redis import RedisError

import cluster
import config
import ice
import lifecycle
import logs
import metrics
import phone
import pipeline
import providers
import rules
import slots
import storage
from agent import chat
from agent.spec import AgentSpec, Business, Context
from logs import event

PORT = int(config.number("VOICE_PORT", 8766))
HOST = config.read_env("VOICE_HOST") or "127.0.0.1"
MAX_CALL_SECONDS = int(config.number("MAX_CALL_SECONDS", 600))
MAX_ACTIVE_CALLS = int(config.number("TOTAL_MAX_CONCURRENT", 8))
RETRY_SECONDS = config.number("RETRY_SECONDS", 5)
# Calls this one service can carry. 0 makes it only pass calls on to the others.
WORKER_MAX_CALLS = int(config.number("WORKER_MAX_CALLS", MAX_ACTIVE_CALLS))
CALL_STARTS_PER_MINUTE = int(config.number("ORG_CALL_STARTS_PER_MINUTE", 20))
CALL_STARTS_PER_DAY = int(config.number("ORG_DAILY_CALLS", 100))
SESSION_ID = r"^[0-9a-f-]{36}$"  # also keeps file names safe

calls = {}  # session id -> the call running (or recently ended) on this service
handler = SmallWebRTCRequestHandler()
shared = cluster.connect(HOST, PORT, WORKER_MAX_CALLS)
beat = cluster.Beat(shared, calls)


def give_back(call):
    """Frees the line of an ended call. If Redis is away the line expires by itself."""

    def release():
        with contextlib.suppress(RedisError):
            shared.release(call["sessionId"], call["workspaceId"])

    try:
        asyncio.get_running_loop().run_in_executor(None, release)
    except RuntimeError:
        release()


def count_call(call):
    """Adds an ended call to the totals that monitoring reads."""
    added = metrics.counters(call["state"], call["reason"], lifecycle.connected_seconds(call), call.get("metrics") or metrics.CallMetrics())

    def add():
        with contextlib.suppress(RedisError):
            shared.count(added)

    try:
        asyncio.get_running_loop().run_in_executor(None, add)
    except RuntimeError:
        add()


lifecycle.on_finish.extend([give_back, count_call])


def only_our_app(x_voice_secret: str = Header(default="")):
    if not config.service_secret() or not hmac.compare_digest(x_voice_secret.encode(), config.service_secret().encode()):
        raise HTTPException(403, "Not allowed")


uploading = set()  # session ids whose file is on its way to storage


def upload_recordings():
    """Moves finished recordings, earlier ones included, to storage. What fails stays and is tried again."""
    for path in sorted(lifecycle.RECORDINGS.glob("*.wav")):
        session_id = path.stem
        call = calls.get(session_id)
        if not re.match(SESSION_ID, session_id) or (call and not call["done"]):
            continue
        # Marked before asking whether it was deleted; a delete marks before asking this. One of them sees the other.
        uploading.add(session_id)
        try:
            if shared.is_deleted(session_id):
                path.unlink(missing_ok=True)
                continue
            storage.upload(path, session_id)
            if storage.keep_local():
                (lifecycle.RECORDINGS / "uploaded").mkdir(mode=0o700, exist_ok=True)
                path.replace(lifecycle.RECORDINGS / "uploaded" / path.name)
            else:
                path.unlink(missing_ok=True)
        except Exception as error:
            event("recording.upload_failed", "WARNING", error=type(error).__name__)
            return
        finally:
            uploading.discard(session_id)


def storage_missing(workers, worker_id, stored, allowed):
    """A recording on one service's disk is lost to the others when that service is down."""
    return not stored and not allowed and any(w["id"] != worker_id for w in workers)


async def report():
    """Sends what happens to calls to the app. Nothing slow belongs here: the website acts on these reports."""
    while True:
        try:
            await asyncio.to_thread(lifecycle.journal.deliver)
        except Exception as error:
            event("report.failed", "WARNING", error=type(error).__name__)
        with contextlib.suppress(asyncio.TimeoutError):
            await asyncio.wait_for(lifecycle.news.wait(), RETRY_SECONDS)
        lifecycle.news.clear()


async def upkeep():
    """Finishes and uploads recordings, and once an hour asks the app to delete what is too old."""
    next_cleanup = 0
    while True:
        try:
            # Audio left by calls that ended without closing their recording.
            lifecycle.recover_recordings({c["sessionId"] for c in calls.values() if not c["done"]})
            if storage.enabled():
                await asyncio.to_thread(upload_recordings)
            if time.monotonic() >= next_cleanup:
                next_cleanup = time.monotonic() + 60
                lifecycle.delete_old_recordings()
                if await asyncio.to_thread(lifecycle.send_to_app, {"type": "maintenance"}) == 200:
                    next_cleanup = time.monotonic() + 3600
        except Exception as error:
            event("upkeep.failed", "WARNING", error=type(error).__name__)
        await asyncio.sleep(RETRY_SECONDS)


@contextlib.asynccontextmanager
async def lifespan(app):
    lifecycle.journal.recover()
    others = []
    with contextlib.suppress(RedisError):
        others = await asyncio.to_thread(shared.workers)
    if storage_missing(others, shared.id, storage.enabled(), config.read_env("ALLOW_LOCAL_RECORDINGS") == "1"):
        raise RuntimeError("More than one voice service needs recording storage: set S3_BUCKET")
    with contextlib.suppress(RedisError):
        await asyncio.to_thread(beat.once)
    tasks = [asyncio.create_task(job) for job in (report(), upkeep(), beat.run())]
    event("service.started", port=PORT, worker=shared.id)
    yield
    for call in list(calls.values()):
        lifecycle.finish(call, "FAILED", "voice service stopped")
    for task in tasks:
        task.cancel()
    with contextlib.suppress(RedisError):
        await asyncio.to_thread(beat.once)
        shared.leave()


def redis_problems():
    """Redis holds the words of calls, so one reachable over a network must ask for a password."""
    address = urllib.parse.urlsplit(config.read_env("REDIS_URL"))
    if not address.hostname or address.hostname in ("127.0.0.1", "localhost", "::1") or address.password:
        return []
    return ["REDIS_URL needs a password when Redis is on another machine"]


def problems():
    found = config.problems() + providers.problems(rules.LANGUAGE_NAMES) + storage.problems() + ice.problems() + phone.problems()
    return found + redis_problems()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
live = APIRouter(prefix="/live", dependencies=[Depends(only_our_app)])


# For Docker and monitoring. No secret needed, so they say nothing about any call or setting.
@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/health/ready")
async def ready():
    broken = problems()
    if broken:
        return JSONResponse({"status": "not ready", "problems": len(broken)}, status_code=503)
    if not await asyncio.to_thread(shared.ping):
        return JSONResponse({"status": "not ready", "redis": "down"}, status_code=503)
    active = sum(not c["done"] for c in calls.values())
    return {
        "status": "ok", "redis": "ok", "workers": len(await asyncio.to_thread(shared.workers)),
        "activeCalls": active, "maxCalls": WORKER_MAX_CALLS, "unreportedCalls": len(list(lifecycle.journal.folder.glob("*.json"))),
    }


@live.get("/providers")
async def provider_status():
    return {"providers": providers.status()}


@live.get("/voices")
async def voices():
    speech = providers.load("tts")
    return {"provider": speech.name, "voices": [{"id": key, "name": name} for key, name in speech.voices.items()]}


tests = chat.Lane()
BUSY = "Too many tests are running. Wait a moment."


@live.post("/chat")
async def test_chat(body: chat.Chat):
    """One line of a typed test. No call is made and nothing is kept."""
    try:
        return await tests.run(body.workspaceId, chat.turn_of, body, providers.load("llm").complete, datetime.now(rules.IST))
    except chat.Busy as error:
        raise HTTPException(429, BUSY) from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    except RuntimeError as error:
        # Not the message itself: a provider's answer can quote what was typed.
        event("chat.failed", "WARNING", error=type(error).__name__)
        raise HTTPException(502, "The model did not answer") from error


class Call(BaseModel):
    """What the app server tells about one call."""

    sessionId: str = Field(pattern=SESSION_ID)  # made by the app server, never by the browser
    workspaceId: int
    callId: int
    maxConcurrent: int = Field(ge=0)
    maxSeconds: int = Field(ge=1)
    agent: AgentSpec
    business: Business
    context: Context = Field(default_factory=Context)


class Offer(Call):
    sdp: str = Field(max_length=100_000)
    type: str


async def owner_elsewhere(session_id):
    """The other service that ran this call, if it is alive: ('id', record). None if it was here or unknown."""
    owner = await asyncio.to_thread(shared.owner, session_id)
    if not owner or owner == shared.id:
        return None
    record = await asyncio.to_thread(shared.worker, owner)
    if not record:
        event("worker.away", "WARNING", workerId=owner)  # the ID that retire_worker.py takes
    return owner, record


async def passed_on(url, path, **kwargs):
    try:
        status, content, headers = await asyncio.to_thread(cluster.forward, url, path, **kwargs)
    except OSError as error:
        event("worker.unreachable", "WARNING", error=type(error).__name__)
        raise HTTPException(503, "The voice service running this call cannot be reached") from error
    kept = {name: headers[name] for name in ("content-type", "content-range", "accept-ranges", "location") if headers.get(name)}
    return Response(content, status_code=status, headers=kept)


@live.get("/metrics")
async def read_metrics():
    totals, workers, lines = await asyncio.to_thread(lambda: (shared.totals(), shared.workers(), shared.lines_in_use()))
    text = metrics.prometheus(totals, workers, lines)
    if storage.enabled():
        text += f"vaani_storage_up {int(await asyncio.to_thread(storage.reachable))}\n"
    return PlainTextResponse(text)


@live.get("/ice")
async def ice_servers(label: str = "caller"):
    """For the caller's browser."""
    return {"iceServers": ice.servers(re.sub(r"[^A-Za-z0-9_-]", "", label)[:40]), "iceTransportPolicy": ice.policy()}


@live.post("/offer")
async def offer(body: Offer, x_voice_hop: str = Header(default="")):
    """Runs the call on the least busy service, here or elsewhere."""
    if body.sessionId in calls:
        raise HTTPException(409, "This call already started")
    if x_voice_hop:
        return await accept(body)
    workers = await asyncio.to_thread(shared.workers)
    # Just after Redis restarted this service may not be listed yet, but it is certainly here.
    me = {"id": shared.id, "url": shared.url, "max": shared.max_calls, "active": sum(not c["done"] for c in calls.values())}
    workers = [me] + [w for w in workers if w["id"] != shared.id]
    free = sorted((w for w in workers if w["active"] < w["max"]), key=lambda w: (w["active"] / w["max"], w["id"] != shared.id))
    for worker in free:
        if worker["id"] == shared.id:
            try:
                return await accept(body)
            except HTTPException as error:
                if error.detail != "worker":
                    raise
                continue
        try:
            status, content, _ = await asyncio.to_thread(cluster.forward, worker["url"], "/live/offer", "POST", body.model_dump(mode="json", by_alias=True))
        except OSError as error:
            event("worker.unreachable", "WARNING", error=type(error).__name__)
            continue
        if not (status == 429 and b'"worker"' in content):
            return Response(content, status_code=status, media_type="application/json")
    raise HTTPException(429, "Too many calls at once")


async def accept(body, begin=None):
    """Takes a line and starts the call on this service. `begin` is how: WebRTC, or waiting for a phone stream."""
    if len([c for c in calls.values() if not c["done"]]) >= WORKER_MAX_CALLS:
        raise HTTPException(429, "worker")
    refused = await asyncio.to_thread(shared.take, body.sessionId, body.workspaceId, MAX_ACTIVE_CALLS, body.maxConcurrent, CALL_STARTS_PER_MINUTE, CALL_STARTS_PER_DAY)
    if refused == "duplicate":
        raise HTTPException(409, "This call already started")
    if refused != "ok":
        event("call.refused", callId=body.callId, workspaceId=body.workspaceId, limit=refused)
        await asyncio.to_thread(shared.count, {f'calls_refused_total{{limit="{refused}"}}': 1})
        raise HTTPException(429, refused if refused in ("worker", "day") else "Too many calls at once")
    for session_id in [k for k, c in calls.items() if c["done"]][: max(0, len(calls) - 99)]:
        del calls[session_id]
    call = calls[body.sessionId] = {
        "sessionId": body.sessionId, "workspaceId": body.workspaceId, "callId": body.callId,
        "state": "RINGING", "reason": "", "lines": [], "task": None, "worker": None, "done": False,
        "started": None, "startedAt": None, "ended": None,
        "hours": (body.business.opens, body.business.closes, body.business.closedDays),
        "booked": {slots.start_of(t) for t in body.context.booked},
        "slot": None, "saying": "",
    }
    try:
        return await (begin or connect)(call, body)
    except Exception:
        # Whatever went wrong, the line must not stay taken.
        lifecycle.finish(call, "FAILED", "could not connect")
        raise


async def connect(call, body):
    lifecycle.checkpoint(call)
    max_seconds = longest(body)

    async def start(connection):
        call["task"] = asyncio.create_task(
            pipeline.run_call(connection, call, body.agent, body.business, body.context, max_seconds)
        )

    # This service's own way out, with a password fresh enough for this call.
    handler.update_ice_servers([IceServer(**server) for server in ice.servers("voice")])
    answer = await handler.handle_web_request(
        request=SmallWebRTCRequest(sdp=body.sdp, type=body.type), webrtc_connection_callback=start
    )
    # So that others know where this call is before the next heartbeat.
    with contextlib.suppress(RedisError):
        await asyncio.to_thread(beat.once)
    return answer


def longest(body):
    return min(body.maxSeconds, body.agent.maxCallSeconds, MAX_CALL_SECONDS)


waiting = {}  # one-time address of a phone call -> (call, what the app said about it)


async def ring(call, body):
    """A phone call: hands out an address for the phone company's audio, good once and for a short time."""
    lifecycle.checkpoint(call)
    token, url = phone.address()
    waiting[token] = (call, body)

    async def give_up():
        try:
            await asyncio.sleep(pipeline.CONNECT_SECONDS)
        finally:  # also when the call was stopped first, so no address is left behind
            unused = waiting.pop(token, None)
        if unused:
            lifecycle.finish(call, "FAILED", "never connected")

    call["task"] = asyncio.create_task(give_up())
    with contextlib.suppress(RedisError):
        await asyncio.to_thread(beat.once)
    return {"url": url}


@live.post("/phone")
async def phone_call(body: Call):
    """A call coming in from the phone company. Its audio arrives here, so it is not passed to another service."""
    if not phone.enabled():
        raise HTTPException(503, "Phone calls are not set up")
    if body.sessionId in calls:
        raise HTTPException(409, "This call already started")
    try:
        return await accept(body, ring)
    except HTTPException as error:
        if error.detail != "worker":
            raise
        raise HTTPException(429, "Too many calls at once") from error


def state(call):
    slot = call["slot"].isoformat() if call["slot"] else None
    return {"lines": call["lines"], "done": call["done"], "slot": slot, "seconds": lifecycle.connected_seconds(call)}


@live.get("/transcript/{session_id}")
async def transcript(session_id: str, x_voice_hop: str = Header(default="")):
    call = calls.get(session_id)
    if call:
        return state(call)
    if not x_voice_hop and re.match(SESSION_ID, session_id):
        other = await owner_elsewhere(session_id)
        if other and other[1]:
            return await passed_on(other[1]["url"], f"/live/transcript/{session_id}")
    raise HTTPException(404, "Call not found")


@live.post("/stop/{session_id}")
async def stop(session_id: str, x_voice_hop: str = Header(default="")):
    call = calls.get(session_id)
    if not call:
        if not x_voice_hop and re.match(SESSION_ID, session_id):
            other = await owner_elsewhere(session_id)
            if other:
                if not other[1]:
                    # Not "unknown": the website would cancel a call that may be running, and lose its minutes.
                    raise HTTPException(503, "The voice service running this call is away")
                return await passed_on(other[1]["url"], f"/live/stop/{session_id}", method="POST", body={})
        raise HTTPException(404, "Call not found")
    if not call["done"]:
        call["ended"] = call["ended"] or time.monotonic()
        if call["worker"]:
            await call["worker"].cancel()
            await asyncio.wait([call["task"]], timeout=10)
        if call["task"] and not call["done"]:
            call["task"].cancel()
        lifecycle.finish(call, "COMPLETED" if call["started"] is not None else "CANCELLED", call["reason"])
    return state(call)


@live.get("/recording/{session_id}")
async def recording(session_id: str, range: str = Header(default=""), x_voice_hop: str = Header(default="")):
    """The audio itself while it is on a disk here, else a short-lived link to the storage."""
    if not re.match(SESSION_ID, session_id):
        raise HTTPException(404, "No recording")
    for path in lifecycle.local_copies(session_id)[:2]:
        if path.is_file():
            return FileResponse(path, media_type="audio/wav")
    if storage.enabled():
        if await asyncio.to_thread(storage.exists, session_id):
            return RedirectResponse(await asyncio.to_thread(storage.link, session_id), status_code=302)
    if not x_voice_hop:
        other = await owner_elsewhere(session_id)
        if other and other[1]:
            return await passed_on(other[1]["url"], f"/live/recording/{session_id}", headers={"Range": range} if range else None)
    raise HTTPException(404, "No recording")


@live.delete("/recording/{session_id}")
async def delete_recording(session_id: str, x_voice_hop: str = Header(default="")):
    """Removes everything of a call: here, in storage and where it ran. Anything but 2xx is asked again later."""
    if not re.match(SESSION_ID, session_id):
        raise HTTPException(404, "No recording")
    call = calls.get(session_id)
    if call and not call["done"]:
        raise HTTPException(409, "The call is still running")
    await asyncio.to_thread(shared.mark_deleted, session_id)
    if session_id in uploading:
        # Saying "deleted" now would leave the copy that is about to arrive. The website asks again.
        raise HTTPException(503, "The recording is still being saved")
    for path in lifecycle.local_copies(session_id):
        path.unlink(missing_ok=True)
    lifecycle.journal.delete(session_id)  # an unsent report holds the words spoken
    await asyncio.to_thread(shared.forget, [session_id])
    calls.pop(session_id, None)
    stored = False
    if storage.enabled():
        try:
            stored = await asyncio.to_thread(storage.delete, session_id)
        except Exception as error:
            event("recording.delete_failed", "WARNING", error=type(error).__name__)
            raise HTTPException(503, "The recording storage cannot be reached") from error
    # An uploaded recording has no other copy. Otherwise the file may be on the service that ran the call.
    if not x_voice_hop and not (stored and not storage.keep_local()):
        other = await owner_elsewhere(session_id)
        if other:
            if not other[1]:
                raise HTTPException(503, "The voice service holding this recording is away")
            return await passed_on(other[1]["url"], f"/live/recording/{session_id}", method="DELETE")
    return {"deleted": True}


@live.post("/summary")
async def summary(body: dict):
    try:
        complete = providers.load("llm").complete
        if "testOf" in body:  # asked from a typed test, so it waits with the other tests
            return await tests.run(body["testOf"], rules.summarize, body, complete)
        return await asyncio.to_thread(rules.summarize, body, complete)
    except chat.Busy as error:
        raise HTTPException(429, BUSY) from error
    except RuntimeError as error:
        event("summary.failed", "WARNING", error=str(error)[:200])
        raise HTTPException(502, str(error)) from error


app.include_router(live)


@app.websocket("/plivo/stream/{token}")
async def plivo_stream(socket: WebSocket, token: str):
    """The one public way in for audio. Only Plivo, at an address we just gave out, gets past it."""
    signed = phone.signed(token, socket.headers.get("x-plivo-signature-v3-nonce", ""), socket.headers.get("x-plivo-signature-v3", ""))
    found = waiting.pop(token, None) if signed else None
    if not found or found[0]["done"]:
        event("phone.refused", "WARNING", reason="signature" if not signed else "address")
        await socket.close(code=1008)
        return
    call, body = found
    call["task"].cancel()  # it arrived, so stop waiting for it
    try:
        await socket.accept()
        stream_id = await phone.stream_id(socket, pipeline.CONNECT_SECONDS)
    except Exception:
        lifecycle.finish(call, "FAILED", "never connected")
        return
    transport = phone.transport(socket, stream_id)
    call["task"] = asyncio.create_task(
        pipeline.run_call(None, call, body.agent, body.business, body.context, longest(body), transport=transport)
    )
    await asyncio.wait([call["task"]])


@app.exception_handler(RedisError)
async def redis_down(request, error):
    event("redis.unavailable", "ERROR", error=type(error).__name__)
    return JSONResponse({"detail": "Calls cannot be started or followed right now"}, status_code=503)


if __name__ == "__main__":
    logs.setup()
    broken = problems()
    if broken:
        raise SystemExit("Fix these settings in backend/.env or the environment:\n- " + "\n- ".join(broken))
    lifecycle.delete_old_recordings()
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning", log_config=None)
