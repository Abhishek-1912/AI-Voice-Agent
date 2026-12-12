"""Live voice calls for the app: the browser talks to the AI, no buttons, and can interrupt it.

Only our app server may call these endpoints (shared secret). The audio itself goes browser <-> here.
Run:  .venv/bin/python live.py
"""
import asyncio
import hmac
import re
import time
import wave
from datetime import datetime, timedelta
from pathlib import Path

import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    Frame,
    InterruptionFrame,
    LLMContextFrame,
    LLMFullResponseStartFrame,
    LLMTextFrame,
    TTSSpeakFrame,
)
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.audio.audio_buffer_processor import AudioBufferProcessor
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair, LLMUserAggregatorParams
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.services.sarvam.llm import SarvamLLMService
from pipecat.services.sarvam.stt import SarvamSTTService
from pipecat.services.sarvam.tts import SarvamTTSService
from pipecat.transcriptions.language import Language
from pipecat.transports.base_transport import TransportParams
from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequest, SmallWebRTCRequestHandler
from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport
from pipecat.turns.user_stop import SpeechTimeoutUserTurnStopStrategy
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.workers.runner import WorkerRunner
from pydantic import BaseModel, Field

import slots
import voice_test as sarvam

PORT = 8766
MAX_CALL_SECONDS = 600
MAX_ACTIVE_CALLS = 5
KEEP_SECONDS = 90 * 24 * 3600  # the privacy page promises deletion after 90 days
RECORDINGS = Path(__file__).parent / "recordings"
SESSION_ID = r"^[0-9a-f-]{36}$"  # also keeps file names safe
# Callers must be told. Added to greetings that do not already say it.
SAYS_RECORDED = re.compile(r"record|రికార్డ|रिकॉर्ड|रिकार्ड", re.I)
NOTICE = {
    "te-IN": "ఈ కాల్ రికార్డ్ అవుతుంది.",
    "hi-IN": "यह कॉल रिकॉर्ड की जा रही है।",
    "en-IN": "This call is being recorded.",
}
LANGUAGE_CODES = {"te-IN": Language.TE_IN, "hi-IN": Language.HI_IN, "en-IN": Language.EN_IN}

calls = {}  # session id -> {"lines", "task", "done", "hours", "booked", "slot", "saying"}
handler = SmallWebRTCRequestHandler()


# Words that show the caller picked one of the times we offered.
CHOSE = re.compile(r"\d|గంట|మొదట|రెండ|बजे|पहल|दूसर|o.?clock|first|second", re.I)


class Guard(FrameProcessor):
    """Checks each caller turn before the model answers: requested times, and where we were cut off."""

    def __init__(self, language, call, **kwargs):
        super().__init__(**kwargs)
        self.language = language
        self.call = call
        self.speaking = False
        self.cut_off = None  # what we were saying when the caller interrupted
        self.offered = False  # we offered other times, so the next answer may pick one

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, BotStartedSpeakingFrame):
            self.speaking = True
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self.speaking = False
        elif isinstance(frame, InterruptionFrame) and self.speaking:
            self.cut_off = self.call["saying"]
        elif isinstance(frame, LLMContextFrame) and direction == FrameDirection.DOWNSTREAM:
            await self.answer(frame)
            return
        await self.push_frame(frame, direction)

    async def answer(self, frame):
        messages = frame.context.get_messages()
        history = [
            {"role": m["role"], "content": m["content"]}
            for m in messages
            if isinstance(m, dict) and m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)
        ]
        cut_off, self.cut_off = self.cut_off, None
        offered, self.offered = self.offered, False
        notes = []
        said_time = bool(history) and bool(sarvam.TIME_WORDS.search(history[-1]["content"]))
        if history and history[-1]["role"] == "user" and (offered or said_time):
            now = datetime.now(sarvam.IST)
            try:
                wanted = await asyncio.to_thread(sarvam.asked_time, history, now)
            except Exception as error:
                print("time check failed:", error)
                wanted = None
            # The caller named no day, so keep the day we were already talking about.
            if wanted and not sarvam.named_day(history[-1]["content"], now):
                others = self.call.get("others", []) if offered else []
                days = {slot.date() for slot in others} or ({self.call["slot"].date()} if self.call["slot"] else set())
                if len(days) == 1 and not (sarvam.TODAY.search(history[-1]["content"]) or sarvam.TOMORROW.search(history[-1]["content"])):
                    day = days.pop()
                    wanted = wanted.replace(year=day.year, month=day.month, day=day.day)
            # We offered other times; unless the caller picked one, they still want what they asked for.
            if wanted and slots.start_of(wanted) in self.call.get("others", []) and not CHOSE.search(history[-1]["content"]):
                wanted = self.call["refused"].replace(year=wanted.year, month=wanted.month, day=wanted.day)
            # Do not repeat a refusal when the caller has moved on to something else.
            if wanted and (said_time or wanted != self.call.get("refused")):
                if sarvam.both_days(history[-1]["content"]):
                    self.offered = True
                    self.call["slot"], self.call["saying"] = None, sarvam.WHICH_DAY[self.language]
                    await self.push_frame(TTSSpeakFrame(self.call["saying"]))
                    return
                state, others = slots.check(wanted, self.call["booked"], now, self.call["hours"])
                if state != "free":
                    self.call["refused"], self.call["slot"], self.call["others"] = wanted, None, others
                    if state == "past":
                        text = sarvam.TIME_PASSED[self.language]
                    else:
                        text = slots.reply(state, others, self.language, now, self.call["hours"])
                        self.offered = True
                    self.call["saying"] = text
                    await self.push_frame(TTSSpeakFrame(text))
                    return
                self.call["slot"] = slots.start_of(wanted)
                notes.append(
                    f"The caller wants {slots.spoken(self.call['slot'], self.language, now)} and it is free. "
                    "Use exactly this day and time. Say you have noted it and the team will confirm."
                )
        if cut_off:
            notes.append(
                f'The caller interrupted you while you were saying: "{cut_off}". They may not have heard it all. '
                "First respond to what they just said, then continue from that point without starting over."
            )
        last = messages[-1] if messages else None
        if notes and isinstance(last, dict) and last.get("role") == "user" and isinstance(last.get("content"), str):
            # A copy for this one reply, so the notes never enter the saved conversation.
            note = {**last, "content": f'{last["content"]}\n\n[System note, not said by the caller: {" ".join(notes)}]'}
            frame = LLMContextFrame(LLMContext(messages[:-1] + [note]))
        await self.push_frame(frame, FrameDirection.DOWNSTREAM)


class Saying(FrameProcessor):
    """Keeps the reply the model is producing, so we know what an interruption cut off."""

    def __init__(self, call, **kwargs):
        super().__init__(**kwargs)
        self.call = call

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, LLMFullResponseStartFrame):
            self.call["saying"] = ""
        elif isinstance(frame, LLMTextFrame):
            self.call["saying"] += frame.text
        await self.push_frame(frame, direction)


def delete_old_recordings():
    for path in RECORDINGS.glob("*.wav"):
        if time.time() - path.stat().st_mtime > KEEP_SECONDS:
            path.unlink(missing_ok=True)


def save_recording(session_id, audio, sample_rate, channels):
    RECORDINGS.mkdir(mode=0o700, exist_ok=True)
    delete_old_recordings()
    with wave.open(str(RECORDINGS / f"{session_id}.wav"), "wb") as file:
        file.setnchannels(channels)
        file.setsampwidth(2)
        file.setframerate(sample_rate)
        file.writeframes(audio)


async def run_call(connection, call, session_id, language, greeting, instructions):
    if not SAYS_RECORDED.search(greeting):
        greeting = f"{greeting} {NOTICE[language]}"
    recorder = AudioBufferProcessor(sample_rate=16000)
    transport = SmallWebRTCTransport(
        webrtc_connection=connection,
        params=TransportParams(audio_in_enabled=True, audio_out_enabled=True),
    )
    stt = SarvamSTTService(
        api_key=sarvam.KEY, settings=SarvamSTTService.Settings(model="saaras:v4", language=LANGUAGE_CODES[language])
    )
    llm = SarvamLLMService(
        api_key=sarvam.KEY,
        settings=SarvamLLMService.Settings(
            model="sarvam-105b-conversations",
            system_instruction=sarvam.system_prompt(instructions, language, datetime.now(sarvam.IST)),
            temperature=0.1,
            max_tokens=200,
        ),
    )
    tts = SarvamTTSService(
        api_key=sarvam.KEY,
        settings=SarvamTTSService.Settings(model="bulbul:v3", voice="priya", language=LANGUAGE_CODES[language]),
    )
    user, assistant = LLMContextAggregatorPair(
        LLMContext(),
        user_params=LLMUserAggregatorParams(
            vad_analyzer=SileroVADAnalyzer(),
            # Reply after a short silence.
            user_turn_strategies=UserTurnStrategies(stop=[SpeechTimeoutUserTurnStopStrategy(user_speech_timeout=0.7)]),
        ),
    )
    worker = PipelineWorker(
        Pipeline([transport.input(), stt, user, Guard(language, call), llm, Saying(call), tts, transport.output(), recorder, assistant]),
        idle_timeout_secs=120,
    )

    @recorder.event_handler("on_audio_data")
    async def recorded(processor, audio, sample_rate, channels):
        if audio:
            await asyncio.to_thread(save_recording, session_id, audio, sample_rate, channels)

    @user.event_handler("on_user_turn_stopped")
    async def heard(aggregator, strategy, message):
        if message.content:
            call["lines"].append({"speaker": "Caller", "text": message.content})

    @assistant.event_handler("on_assistant_turn_stopped")
    async def said(aggregator, message):
        if message.content:
            call["lines"].append({"speaker": "AI", "text": message.content})

    @transport.event_handler("on_client_connected")
    async def greet(transport, client):
        call["started"] = time.monotonic()
        await recorder.start_recording()
        call["saying"] = greeting
        await worker.queue_frames([TTSSpeakFrame(greeting)])

    @transport.event_handler("on_client_disconnected")
    async def hang_up(transport, client):
        call["ended"] = call["ended"] or time.monotonic()
        await worker.cancel()

    runner = WorkerRunner(handle_sigint=False)
    await runner.add_workers(worker)
    try:
        await asyncio.wait_for(runner.run(), MAX_CALL_SECONDS)
    finally:
        call["ended"] = call["ended"] or time.monotonic()
        call["done"] = True


def only_our_app(x_voice_secret: str = Header(default="")):
    if not sarvam.SERVICE_SECRET or not hmac.compare_digest(x_voice_secret.encode(), sarvam.SERVICE_SECRET.encode()):
        raise HTTPException(403, "Not allowed")


app = FastAPI(dependencies=[Depends(only_our_app)], docs_url=None, redoc_url=None, openapi_url=None)


class Offer(BaseModel):
    sdp: str = Field(max_length=100_000)
    type: str
    sessionId: str = Field(pattern=SESSION_ID)
    language: str
    greeting: str = Field(max_length=400)
    instructions: str = Field(max_length=12000)
    opens: int = Field(540, ge=0, le=1440)
    closes: int = Field(1260, ge=0, le=1440)
    closedDays: int = Field(0, ge=0, le=126)
    booked: list[datetime] = Field(default_factory=list, max_length=500)


@app.post("/live/offer")
async def offer(body: Offer):
    if body.language not in LANGUAGE_CODES:
        raise HTTPException(400, "Unknown language")
    if body.sessionId in calls:
        raise HTTPException(409, "This call already started")
    if sum(not c["done"] for c in calls.values()) >= MAX_ACTIVE_CALLS:
        raise HTTPException(429, "Too many calls at once")
    while len(calls) >= 100:
        calls.pop(next(iter(calls)))
    booked = {slots.start_of(t) for t in body.booked}
    call = calls[body.sessionId] = {
        "lines": [], "task": None, "done": False, "started": None, "ended": None, "hours": (body.opens, body.closes, body.closedDays), "booked": booked, "slot": None, "saying": ""
    }

    async def start(connection):
        call["task"] = asyncio.create_task(run_call(connection, call, body.sessionId, body.language, body.greeting, body.instructions))

    return await handler.handle_web_request(
        request=SmallWebRTCRequest(sdp=body.sdp, type=body.type), webrtc_connection_callback=start
    )


def connected_seconds(call):
    """How long the caller has been connected. This is what a business is charged for."""
    if call["started"] is None:
        return 0
    return round((call["ended"] or time.monotonic()) - call["started"])


def state(call):
    slot = call["slot"].isoformat() if call["slot"] else None
    return {"lines": call["lines"], "done": call["done"], "slot": slot, "seconds": connected_seconds(call)}


@app.get("/live/transcript/{session_id}")
async def transcript(session_id: str):
    call = calls.get(session_id)
    if not call:
        raise HTTPException(404, "Call not found")
    return state(call)


@app.post("/live/stop/{session_id}")
async def stop(session_id: str):
    call = calls.get(session_id)
    if not call:
        raise HTTPException(404, "Call not found")
    if call["task"] and not call["done"]:
        call["task"].cancel()
    call["ended"] = call["ended"] or time.monotonic()
    call["done"] = True
    return state(call)


@app.get("/live/recording/{session_id}")
async def recording(session_id: str):
    path = RECORDINGS / f"{session_id}.wav"
    if not re.match(SESSION_ID, session_id) or not path.is_file():
        raise HTTPException(404, "No recording")
    return FileResponse(path, media_type="audio/wav")


@app.post("/live/summary")
async def summary(body: dict):
    try:
        return await asyncio.to_thread(sarvam.summarize, body)
    except RuntimeError as error:
        raise HTTPException(502, str(error))


if __name__ == "__main__":
    if not sarvam.KEY or not sarvam.SERVICE_SECRET:
        raise SystemExit("Put SARVAM_API_KEY and VOICE_SERVICE_SECRET in backend/.env")
    delete_old_recordings()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
