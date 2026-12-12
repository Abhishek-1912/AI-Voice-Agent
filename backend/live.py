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
from datetime import datetime

import uvicorn
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequest, SmallWebRTCRequestHandler
from pydantic import BaseModel, Field

import config
import lifecycle
import logs
import pipeline
import providers
import rules
import slots
from logs import event

PORT = int(config.number("VOICE_PORT", 8766))
HOST = config.read_env("VOICE_HOST") or "127.0.0.1"
MAX_CALL_SECONDS = int(config.number("MAX_CALL_SECONDS", 600))
MAX_ACTIVE_CALLS = int(config.number("TOTAL_MAX_CONCURRENT", 5))
RETRY_SECONDS = config.number("RETRY_SECONDS", 5)
SESSION_ID = r"^[0-9a-f-]{36}$"  # also keeps file names safe

calls = {}  # session id -> the running (or recently ended) call
handler = SmallWebRTCRequestHandler()


def only_our_app(x_voice_secret: str = Header(default="")):
    if not config.service_secret() or not hmac.compare_digest(x_voice_secret.encode(), config.service_secret().encode()):
        raise HTTPException(403, "Not allowed")


async def report():
    """Sends finished calls to the app, and once an hour asks it to delete what is too old."""
    next_cleanup = 0
    while True:
        try:
            await asyncio.to_thread(lifecycle.journal.deliver)
            if time.monotonic() >= next_cleanup:
                next_cleanup = time.monotonic() + 60
                lifecycle.delete_old_recordings()
                if await asyncio.to_thread(lifecycle.send_to_app, {"type": "maintenance"}) == 200:
                    next_cleanup = time.monotonic() + 3600
        except Exception as error:
            event("report.failed", "WARNING", error=type(error).__name__)
        with contextlib.suppress(asyncio.TimeoutError):
            await asyncio.wait_for(lifecycle.news.wait(), RETRY_SECONDS)
        lifecycle.news.clear()


@contextlib.asynccontextmanager
async def lifespan(app):
    lifecycle.journal.recover()
    reporter = asyncio.create_task(report())
    event("service.started", port=PORT)
    yield
    for call in list(calls.values()):
        lifecycle.finish(call, "FAILED", "voice service stopped")
    reporter.cancel()


def problems():
    return config.problems() + providers.problems(rules.LANGUAGE_NAMES)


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
    active = sum(not c["done"] for c in calls.values())
    return {"status": "ok", "activeCalls": active, "maxCalls": MAX_ACTIVE_CALLS, "unreportedCalls": len(list(lifecycle.journal.folder.glob("*.json")))}


class Offer(BaseModel):
    sdp: str = Field(max_length=100_000)
    type: str
    sessionId: str = Field(pattern=SESSION_ID)  # made by the app server, never by the browser
    workspaceId: int
    callId: int
    maxConcurrent: int = Field(ge=0)
    maxSeconds: int = Field(ge=1)
    language: str
    greeting: str = Field(max_length=400)
    instructions: str = Field(max_length=12000)
    opens: int = Field(540, ge=0, le=1440)
    closes: int = Field(1260, ge=0, le=1440)
    closedDays: int = Field(0, ge=0, le=126)
    booked: list[datetime] = Field(default_factory=list, max_length=500)


@live.post("/offer")
async def offer(body: Offer):
    if body.language not in rules.LANGUAGE_NAMES:
        raise HTTPException(400, "Unknown language")
    if body.sessionId in calls:
        raise HTTPException(409, "This call already started")
    running = [c for c in calls.values() if not c["done"]]
    if len(running) >= MAX_ACTIVE_CALLS or sum(c["workspaceId"] == body.workspaceId for c in running) >= body.maxConcurrent:
        raise HTTPException(429, "Too many calls at once")
    for session_id in [k for k, c in calls.items() if c["done"]][: max(0, len(calls) - 99)]:
        del calls[session_id]
    call = calls[body.sessionId] = {
        "sessionId": body.sessionId, "workspaceId": body.workspaceId, "callId": body.callId,
        "state": "RINGING", "reason": "", "lines": [], "task": None, "worker": None, "done": False,
        "started": None, "startedAt": None, "ended": None,
        "hours": (body.opens, body.closes, body.closedDays), "booked": {slots.start_of(t) for t in body.booked},
        "slot": None, "saying": "",
    }
    lifecycle.checkpoint(call)
    max_seconds = min(body.maxSeconds, MAX_CALL_SECONDS)

    async def start(connection):
        call["task"] = asyncio.create_task(
            pipeline.run_call(connection, call, body.language, body.greeting, body.instructions, max_seconds)
        )

    try:
        return await handler.handle_web_request(
            request=SmallWebRTCRequest(sdp=body.sdp, type=body.type), webrtc_connection_callback=start
        )
    except Exception:
        lifecycle.finish(call, "FAILED", "could not connect")
        raise


def state(call):
    slot = call["slot"].isoformat() if call["slot"] else None
    return {"lines": call["lines"], "done": call["done"], "slot": slot, "seconds": lifecycle.connected_seconds(call)}


@live.get("/transcript/{session_id}")
async def transcript(session_id: str):
    call = calls.get(session_id)
    if not call:
        raise HTTPException(404, "Call not found")
    return state(call)


@live.post("/stop/{session_id}")
async def stop(session_id: str):
    call = calls.get(session_id)
    if not call:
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
async def recording(session_id: str):
    path = lifecycle.RECORDINGS / f"{session_id}.wav"
    if not re.match(SESSION_ID, session_id) or not path.is_file():
        raise HTTPException(404, "No recording")
    return FileResponse(path, media_type="audio/wav")


@live.delete("/recording/{session_id}")
async def delete_recording(session_id: str):
    if not re.match(SESSION_ID, session_id):
        raise HTTPException(404, "No recording")
    call = calls.get(session_id)
    if call and not call["done"]:
        raise HTTPException(409, "The call is still running")
    (lifecycle.RECORDINGS / f"{session_id}.wav").unlink(missing_ok=True)
    lifecycle.journal.delete(session_id)  # an unsent report holds the words spoken
    calls.pop(session_id, None)
    return {"deleted": True}


@live.post("/summary")
async def summary(body: dict):
    try:
        return await asyncio.to_thread(rules.summarize, body, providers.load("llm").complete)
    except RuntimeError as error:
        event("summary.failed", "WARNING", error=str(error)[:200])
        raise HTTPException(502, str(error)) from error


app.include_router(live)


if __name__ == "__main__":
    logs.setup()
    broken = problems()
    if broken:
        raise SystemExit("Fix these settings in backend/.env or the environment:\n- " + "\n- ".join(broken))
    lifecycle.delete_old_recordings()
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning", log_config=None)
