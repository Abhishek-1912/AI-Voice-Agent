"""The life of a call on this service: what is recorded about it, on disk and to the website."""
import asyncio
import json
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

from config import TLS, read_env, service_secret
from journal import Journal
from logs import event

APP_URL = read_env("APP_URL") or "http://127.0.0.1:3000"
# The privacy page shows the same setting, RETENTION_DAYS.
KEEP_SECONDS = int(read_env("RETENTION_DAYS") or 90) * 24 * 3600
DATA = Path(read_env("VOICE_DATA") or Path(__file__).parent)
RECORDINGS = DATA / "recordings"


def send_to_app(body):
    """Posts one event to the app and returns the HTTP status."""
    request = urllib.request.Request(
        f"{APP_URL}/api/internal/voice-events",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-Voice-Secret": service_secret()},
    )
    try:
        with urllib.request.urlopen(request, timeout=90, context=TLS) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


journal = Journal(DATA / "callstate", send_to_app)
news = asyncio.Event()  # set when there is something to report
on_finish = []  # called with each call that ends


def delete_old_recordings():
    for pattern, folder in (("*.wav", RECORDINGS), ("uploaded/*.wav", RECORDINGS), ("*.json", journal.folder)):
        for path in folder.glob(pattern):
            if time.time() - path.stat().st_mtime > KEEP_SECONDS:
                path.unlink(missing_ok=True)


def save_recording(session_id, audio, sample_rate, channels):
    RECORDINGS.mkdir(mode=0o700, parents=True, exist_ok=True)
    delete_old_recordings()
    # Written under another name first, so a half-written recording is never uploaded or played.
    partial = RECORDINGS / f"{session_id}.part"
    with wave.open(str(partial), "wb") as file:
        file.setnchannels(channels)
        file.setsampwidth(2)
        file.setframerate(sample_rate)
        file.writeframes(audio)
    partial.replace(RECORDINGS / f"{session_id}.wav")


def local_copies(session_id):
    return [RECORDINGS / f"{session_id}.wav", RECORDINGS / "uploaded" / f"{session_id}.wav", RECORDINGS / f"{session_id}.part"]


def connected_seconds(call):
    """How long the caller has been connected. This is what a business is charged for."""
    if call["started"] is None:
        return 0
    return round((call["ended"] or time.monotonic()) - call["started"])


def checkpoint(call):
    """Writes the call to disk, so it survives a restart and can be reported to the app."""
    journal.save({
        "sessionId": call["sessionId"], "workspaceId": call["workspaceId"], "callId": call["callId"],
        "state": call["state"], "reason": call["reason"], "connected": call["started"] is not None,
        "startedAt": call["startedAt"], "seconds": connected_seconds(call), "lines": call["lines"],
        "slot": call["slot"].isoformat() if call["slot"] else None, "ended": call["done"],
        "metrics": call["metrics"].summary() if call.get("metrics") else {},
    })
    news.set()


def finish(call, state, reason=""):
    """Ends a call once. Later calls to this do nothing."""
    if call["done"]:
        return
    call["ended"] = call["ended"] or time.monotonic()
    call["state"], call["reason"], call["done"] = state, reason, True
    checkpoint(call)
    for hook in on_finish:
        hook(call)
    event("call.ended", callId=call["callId"], workspaceId=call["workspaceId"], state=state, reason=reason, seconds=connected_seconds(call))


def clock(seconds):
    return f"{seconds // 60}:{seconds % 60:02d}"


def say(call, speaker, text):
    call["lines"].append({"speaker": speaker, "text": text, "t": clock(connected_seconds(call))})
