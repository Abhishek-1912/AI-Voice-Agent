"""The life of a call on this service: what is recorded about it, on disk and to the website."""
import asyncio
import json
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

import providers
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
    patterns = (("*.wav", RECORDINGS), ("uploaded/*.wav", RECORDINGS), ("*.pcm", RECORDINGS), ("*.part", RECORDINGS), ("*.json", journal.folder))
    for pattern, folder in patterns:
        for path in folder.glob(pattern):
            if time.time() - path.stat().st_mtime > KEEP_SECONDS:
                path.unlink(missing_ok=True)


def add_audio(session_id, audio, sample_rate, channels):
    """Puts the next few seconds of a running call on disk, so a service that dies does not take them with it."""
    RECORDINGS.mkdir(mode=0o700, parents=True, exist_ok=True)
    # The name carries what is needed to turn the raw sound into a recording later.
    with open(RECORDINGS / f"{session_id}.{sample_rate}.{channels}.pcm", "ab") as file:
        file.write(audio)


def close_recording(session_id):
    """Makes the recording from what was written. Does nothing if there is nothing left to do."""
    for raw in RECORDINGS.glob(f"{session_id}.*.pcm"):
        _, sample_rate, channels, _ = raw.name.split(".")
        # Written under another name first, so a half-written recording is never uploaded or played.
        partial = RECORDINGS / f"{session_id}.part"
        with wave.open(str(partial), "wb") as file, open(raw, "rb") as sound:
            file.setnchannels(int(channels))
            file.setsampwidth(2)
            file.setframerate(int(sample_rate))
            while block := sound.read(1 << 20):
                file.writeframes(block)
        partial.replace(RECORDINGS / f"{session_id}.wav")
        raw.unlink()


def recover_recordings(running=(), quiet_seconds=30):
    """Finishes recordings whose call is no longer running here, for example after this service was killed.

    A running call adds to its file every few seconds, so one that has been quiet this long has nobody writing it.
    """
    for raw in list(RECORDINGS.glob("*.pcm")):
        session_id = raw.name.split(".")[0]
        if session_id not in running and time.time() - raw.stat().st_mtime >= quiet_seconds:
            close_recording(session_id)
            event("recording.recovered", sessionId=session_id)


def local_copies(session_id):
    named = [RECORDINGS / f"{session_id}.wav", RECORDINGS / "uploaded" / f"{session_id}.wav", RECORDINGS / f"{session_id}.part"]
    return named + list(RECORDINGS.glob(f"{session_id}.*.pcm"))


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
        "handoff": call.get("handoff", ""), "handoffAt": call.get("handoffAt"),
        "metrics": call["metrics"].summary() if call.get("metrics") else {},
        "usage": call["metrics"].usage if call.get("metrics") else {},
        "providers": {p["kind"]: f'{p["name"]} {p["model"]}'.strip() for p in providers.status() if p["name"]},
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
