"""The real voice service (live.py) with the speech and AI providers replaced, for end-to-end tests.

Everything else is real: WebRTC, the pipeline, call limits, recording and reporting to the app.
"""
import asyncio
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import uvicorn
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    LLMContextFrame,
    MetricsFrame,
    TranscriptionFrame,
    TTSAudioRawFrame,
    TTSSpeakFrame,
    TTSStartedFrame,
    TTSStoppedFrame,
)
from pipecat.metrics.metrics import TTFBMetricsData
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

import lifecycle
import live
import logs
import pipeline
import rules
from providers.sarvam import SarvamLLM

EARLY = "words said over the opening"
LATER = "I want to visit tomorrow at 5 pm"


def later():
    """What the caller says after the opening. A test can write its own words."""
    words = lifecycle.DATA / "caller-says"
    return words.read_text(encoding="utf-8").strip() if words.exists() else LATER


class Hears(FrameProcessor):
    """Says one thing while the opening is playing, and one thing after it."""

    def __init__(self):
        super().__init__()
        self.said = set()

    async def say(self, text, delay):
        if text in self.said:
            return
        self.said.add(text)
        await asyncio.sleep(delay)
        await self.push_frame(TranscriptionFrame(text, "caller", datetime.now().isoformat()))

    async def process_frame(self, frame, direction):
        await super().process_frame(frame, direction)
        if isinstance(frame, BotStartedSpeakingFrame):
            self.create_task(self.say(EARLY, 0.2))
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self.create_task(self.say(later(), 0.3))
        await self.push_frame(frame, direction)


class Thinks(FrameProcessor):
    async def process_frame(self, frame, direction):
        await super().process_frame(frame, direction)
        if not (isinstance(frame, LLMContextFrame) and direction == FrameDirection.DOWNSTREAM):
            await self.push_frame(frame, direction)


class Speaks(FrameProcessor):
    async def process_frame(self, frame, direction):
        await super().process_frame(frame, direction)
        if not isinstance(frame, TTSSpeakFrame):
            return await self.push_frame(frame, direction)
        if (lifecycle.DATA / "voice-down").exists():
            return await self.push_error("the speech provider refused")  # as when its credit runs out
        with open(lifecycle.DATA / "spoken.log", "a", encoding="utf-8") as log:
            log.write(frame.text.replace("\n", " ") + "\n")
        await self.push_frame(MetricsFrame(data=[TTFBMetricsData(processor=self.name, value=0.25)]))
        await self.push_frame(TTSStartedFrame())
        await self.push_frame(TTSAudioRawFrame(audio=b"\x01\x00" * 16000, sample_rate=16000, num_channels=1))
        await self.push_frame(TTSStoppedFrame())


def summarize(request, complete):
    with open(lifecycle.DATA / "summaries.log", "a", encoding="utf-8") as log:
        log.write("summary\n")
    with open(lifecycle.DATA / "collect.log", "a", encoding="utf-8") as log:
        log.write(str(request.get("collect", "")) + "\n")
    if (lifecycle.DATA / "summary-fails").exists():
        raise RuntimeError("provider down")
    answered = lifecycle.DATA / "answered"  # "label=value" on each line, when a test wants its own
    lines = answered.read_text(encoding="utf-8").splitlines() if answered.exists() else ["Name=Ravi"]
    fields = [{"label": line.partition("=")[0], "value": line.partition("=")[2]} for line in lines]
    return {"outcome": "Asked for a visit", "summary": "The caller asked for a visit.", "fields": fields,
            "intent": "Booking", "sentiment": "Positive", "score": 80}


def services(language, prompt, voice):
    with open(lifecycle.DATA / "voice.log", "a", encoding="utf-8") as log:
        log.write(f"{voice.voice} {voice.pace}\n")
    with open(lifecycle.DATA / "prompts.log", "a", encoding="utf-8") as log:
        log.write(prompt.replace("\n", " ") + "\n")
    return Hears(), Thinks(), Speaks(), None


def complete(self, system, messages, max_tokens, temperature):
    """The language model of a typed test: says back what it was given."""
    return f"You said: {messages[-1]['content']}"


SarvamLLM.complete = complete
pipeline.build_services = services
rules.summarize = summarize
rules.asked_time = lambda history, now, complete: (now + timedelta(days=1)).replace(hour=17, minute=0, second=0, microsecond=0)

if __name__ == "__main__":
    logs.setup()
    uvicorn.run(live.app, host=live.HOST, port=live.PORT, log_level="warning")
