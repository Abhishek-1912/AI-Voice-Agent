"""Numbers about calls: how long each step took, how calls ended, and how busy the services are.

Times and counts only, never anything that was said.
"""
import time

from pipecat.frames.frames import BotStartedSpeakingFrame, MetricsFrame, UserStoppedSpeakingFrame
from pipecat.metrics.metrics import LLMUsageMetricsData, TTFBMetricsData, TTSUsageMetricsData
from pipecat.processors.frame_processor import FrameProcessor


class CallMetrics:
    def __init__(self):
        self.steps = {}
        self.spoke = False
        # What the providers charge by. Speech to text is charged by the call's length, which is known anyway.
        self.usage = {"llmIn": 0, "llmOut": 0, "ttsCharacters": 0}

    def add_usage(self, llm_in=0, llm_out=0, tts_characters=0):
        for key, amount in (("llmIn", llm_in), ("llmOut", llm_out), ("ttsCharacters", tts_characters)):
            self.usage[key] += max(int(amount or 0), 0)

    def add(self, step, seconds):
        if 0 < seconds < 60:
            self.steps.setdefault(step, []).append(seconds)

    def summary(self):
        return {
            step: {"count": len(values), "average": round(sum(values) / len(values), 3), "max": round(max(values), 3)}
            for step, values in self.steps.items()
        }


class Measure(FrameProcessor):
    """Reads the timings that pass through the pipeline. `steps` maps a processor's name to 'stt', 'llm' or 'tts'."""

    def __init__(self, metrics, steps, **kwargs):
        super().__init__(**kwargs)
        self.metrics, self.steps = metrics, steps
        self.asked = None

    async def process_frame(self, frame, direction):
        await super().process_frame(frame, direction)
        if isinstance(frame, MetricsFrame):
            for item in frame.data:
                if isinstance(item, TTFBMetricsData) and item.processor in self.steps:
                    self.metrics.add(self.steps[item.processor], item.value)
                elif isinstance(item, LLMUsageMetricsData):
                    self.metrics.add_usage(llm_in=item.value.prompt_tokens, llm_out=item.value.completion_tokens)
                elif isinstance(item, TTSUsageMetricsData):
                    self.metrics.add_usage(tts_characters=item.value)
        elif isinstance(frame, UserStoppedSpeakingFrame):
            self.asked = time.monotonic()
        elif isinstance(frame, BotStartedSpeakingFrame):
            self.metrics.spoke = True
            if not self.asked:
                return await self.push_frame(frame, direction)
            # From deciding the caller has finished to the AI starting to speak. The wait before deciding is not in it.
            self.metrics.add("reply", time.monotonic() - self.asked)
            self.asked = None
        await self.push_frame(frame, direction)


def counters(state, reason, seconds, metrics):
    """What one ended call adds to the totals. Reasons are our own fixed words."""
    added = {f'calls_total{{state="{state}"}}': 1, "call_seconds_total": seconds}
    if state == "FAILED":
        added[f'call_failures_total{{reason="{reason or "unknown"}"}}'] = 1
    for step, values in metrics.steps.items():
        added[f'latency_seconds_sum{{step="{step}"}}'] = round(sum(values), 3)
        added[f'latency_seconds_count{{step="{step}"}}'] = len(values)
    return added


def prometheus(totals, workers, lines):
    """The text format monitoring systems read."""
    out = [f"vaani_{name} {value}" for name, value in sorted(totals.items())]
    for worker in workers:
        out.append(f'vaani_worker_active_calls{{worker="{worker["id"]}"}} {worker["active"]}')
        out.append(f'vaani_worker_capacity{{worker="{worker["id"]}"}} {worker["max"]}')
    out += [f"vaani_workers {len(workers)}", f"vaani_lines_in_use {lines}"]
    return "\n".join(out) + "\n"
