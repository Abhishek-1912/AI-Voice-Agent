"""The streaming conversation: speech in, checks, model, speech out. Providers come from providers/."""
import asyncio
import time
from datetime import datetime, timezone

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
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair, LLMUserAggregatorParams
from pipecat.processors.audio.audio_buffer_processor import AudioBufferProcessor
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.transports.base_transport import TransportParams
from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport
from pipecat.turns.user_mute.mute_until_first_bot_complete_user_mute_strategy import MuteUntilFirstBotCompleteUserMuteStrategy
from pipecat.turns.user_stop import SpeechTimeoutUserTurnStopStrategy
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.workers.runner import WorkerRunner

import disclosure
import metrics
import providers
import rules
import slots
from config import number
from lifecycle import add_audio, checkpoint, close_recording, delete_old_recordings, finish, say
from logs import event

# A browser that asked for a call but sends no audio must not hold a line.
CONNECT_SECONDS = number("CONNECT_SECONDS", 30)
CHECKPOINT_SECONDS = 5
SAMPLE_RATE = 16000
# How much of a call can be lost if this service dies during it.
RECORD_EVERY_SECONDS = 5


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
        said_time = bool(history) and bool(rules.TIME_WORDS.search(history[-1]["content"]))
        if history and history[-1]["role"] == "user" and (offered or said_time):
            now = datetime.now(rules.IST)
            try:
                wanted = await asyncio.to_thread(rules.asked_time, history, now, providers.load("llm").complete)
            except Exception as error:
                event("time_check.failed", "WARNING", error=type(error).__name__)
                wanted = None
            # The caller named no day, so keep the day we were already talking about.
            if wanted and not rules.named_day(history[-1]["content"], now):
                others = self.call.get("others", []) if offered else []
                days = {slot.date() for slot in others} or ({self.call["slot"].date()} if self.call["slot"] else set())
                if len(days) == 1 and not (rules.TODAY.search(history[-1]["content"]) or rules.TOMORROW.search(history[-1]["content"])):
                    day = days.pop()
                    wanted = wanted.replace(year=day.year, month=day.month, day=day.day)
            # We offered other times; unless the caller picked one, they still want what they asked for.
            if wanted and slots.start_of(wanted) in self.call.get("others", []) and not rules.CHOSE.search(history[-1]["content"]):
                wanted = self.call["refused"].replace(year=wanted.year, month=wanted.month, day=wanted.day)
            # Do not repeat a refusal when the caller has moved on to something else.
            if wanted and (said_time or wanted != self.call.get("refused")):
                if rules.both_days(history[-1]["content"]):
                    self.offered = True
                    self.call["slot"], self.call["saying"] = None, rules.WHICH_DAY[self.language]
                    await self.push_frame(TTSSpeakFrame(self.call["saying"]))
                    return
                state, others = slots.check(wanted, self.call["booked"], now, self.call["hours"])
                if state != "free":
                    self.call["refused"], self.call["slot"], self.call["others"] = wanted, None, others
                    if state == "past":
                        text = rules.TIME_PASSED[self.language]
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


def build_services(language, instructions):
    """Speech to text, the model, text to speech and voice detection. Tests replace these."""
    prompt = rules.system_prompt(instructions, language, datetime.now(rules.IST))
    return (
        providers.load("stt").service(language),
        providers.load("llm").service(prompt),
        providers.load("tts").service(language),
        SileroVADAnalyzer(),
    )


async def run_call(connection, call, language, greeting, instructions, max_seconds):
    opening = disclosure.opening(greeting, language)
    recorder = AudioBufferProcessor(sample_rate=SAMPLE_RATE, buffer_size=SAMPLE_RATE * 2 * RECORD_EVERY_SECONDS)
    transport = SmallWebRTCTransport(
        webrtc_connection=connection,
        params=TransportParams(audio_in_enabled=True, audio_out_enabled=True),
    )
    stt, llm, tts, vad = build_services(language, instructions)
    user, assistant = LLMContextAggregatorPair(
        LLMContext(),
        user_params=LLMUserAggregatorParams(
            vad_analyzer=vad,
            # The caller cannot cut off the opening, so they always hear that it is an AI and recorded.
            user_mute_strategies=[MuteUntilFirstBotCompleteUserMuteStrategy()],
            # Reply after a short silence.
            user_turn_strategies=UserTurnStrategies(stop=[SpeechTimeoutUserTurnStopStrategy(user_speech_timeout=0.7)]),
        ),
    )
    call["metrics"] = metrics.CallMetrics()
    measure = metrics.Measure(call["metrics"], {stt.name: "stt", llm.name: "llm", tts.name: "tts"})
    worker = PipelineWorker(
        Pipeline(
            [transport.input(), stt, user, Guard(language, call), llm, Saying(call), tts, measure, transport.output(), recorder, assistant]
        ),
        params=PipelineParams(enable_metrics=True),
        idle_timeout_secs=120,
    )
    call["worker"] = worker

    # Neither handler waits for anything, so the pieces are written in order and the last before closing.
    @recorder.event_handler("on_audio_data")
    async def recorded(processor, audio, sample_rate, channels):
        if audio:
            add_audio(call["sessionId"], audio, sample_rate, channels)

    @recorder.event_handler("on_recording_stopped")
    async def recording_done(processor):
        close_recording(call["sessionId"])
        delete_old_recordings()

    @user.event_handler("on_user_turn_stopped")
    async def heard(aggregator, strategy, message):
        if message.content:
            say(call, "Caller", message.content)

    @assistant.event_handler("on_assistant_turn_stopped")
    async def said(aggregator, message):
        if message.content:
            say(call, "AI", message.content)

    @transport.event_handler("on_client_connected")
    async def greet(transport, client):
        if call["started"] is not None or call["done"]:
            return
        call["started"] = time.monotonic()
        call["startedAt"] = datetime.now(timezone.utc).isoformat()
        call["state"] = "ACTIVE"
        checkpoint(call)
        event("call.started", callId=call["callId"], workspaceId=call["workspaceId"])
        await recorder.start_recording()
        call["saying"] = opening
        await worker.queue_frames([TTSSpeakFrame(opening)])

    @transport.event_handler("on_client_disconnected")
    async def hang_up(transport, client):
        call["ended"] = call["ended"] or time.monotonic()
        await worker.cancel()

    errors = []

    @worker.event_handler("on_pipeline_error")
    async def broke(worker, frame):
        errors.append(frame.error)
        if len(errors) == 1:
            # Not the message itself: it can quote what was being said.
            event("provider.error", "ERROR", callId=call["callId"], workspaceId=call["workspaceId"], processor=getattr(frame.processor, "name", ""))
        if frame.fatal:
            call["reason"] = "voice pipeline error"

    async def watch():
        """Drops a call that never connects, and keeps the time used on disk while it runs."""
        give_up = time.monotonic() + CONNECT_SECONDS
        saved = 0
        while not call["done"]:
            await asyncio.sleep(1)
            if call["started"] is None:
                if time.monotonic() >= give_up:
                    call["reason"] = "never connected"
                    await worker.cancel()
                    return
            elif time.monotonic() - saved >= CHECKPOINT_SECONDS and not call["done"]:
                saved = time.monotonic()
                checkpoint(call)

    watcher = asyncio.create_task(watch())
    state = "FAILED"
    try:
        runner = WorkerRunner(handle_sigint=False)
        await runner.add_workers(worker)
        await asyncio.wait_for(runner.run(), max_seconds)
        state = "COMPLETED"
    except asyncio.TimeoutError:
        state, call["reason"] = "COMPLETED", "time limit"
    except asyncio.CancelledError:
        state = "COMPLETED"
        raise
    except Exception as error:
        event("call.failed", "ERROR", callId=call["callId"], error=type(error).__name__)
        call["reason"] = "voice pipeline error"
    finally:
        watcher.cancel()
        # A call in which the caller heard nothing is not a completed one.
        if call["started"] is not None and errors and not call["metrics"].spoke and not call["reason"]:
            call["reason"] = "speech provider error"
        if call["reason"] in ("never connected", "voice pipeline error", "speech provider error"):
            state = "FAILED"
        elif call["started"] is None:
            state = "CANCELLED"
        finish(call, state, call["reason"])
