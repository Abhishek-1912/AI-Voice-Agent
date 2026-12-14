"""One line of a typed test, decided by the same rules as a voice call.

Nothing is kept here: whoever asks holds the conversation and the booking state, and sends both back.
"""
import asyncio
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

import disclosure
import slots
from agent import turn
from agent.prompt import compose
from agent.spec import AgentSpec, Business, Context


class Busy(Exception):
    """Too many tests are already waiting for the model."""


class Lane:
    """Threads for typed tests alone: calls in progress share the usual ones, and a caller must not wait for a test."""

    def __init__(self, workers=4, each=2, waiting=16):
        self.pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="typed-test")
        self.each, self.waiting, self.running = each, waiting, Counter()

    async def run(self, workspace, work, *args):
        if self.running[workspace] >= self.each or self.running.total() >= self.waiting:
            raise Busy
        self.running[workspace] += 1
        try:
            return await asyncio.get_running_loop().run_in_executor(self.pool, work, *args)
        finally:
            self.running[workspace] -= 1


class Line(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class State(BaseModel):
    """What one line leaves for the next: the time being talked about, and a request for a person."""

    slot: datetime | None = None
    offered: bool = False
    refused: datetime | None = None
    others: list[datetime] = Field(default_factory=list, max_length=4)
    handoff: str = Field("", max_length=300)

    @field_validator("slot", "refused", "others")
    @classmethod
    def sensible(cls, value):
        if any(t and not 2000 < t.year < 2200 for t in (value if isinstance(value, list) else [value])):
            raise ValueError("Not a time")
        return value


class Chat(BaseModel):
    workspaceId: int = 0
    agent: AgentSpec
    business: Business
    context: Context = Field(default_factory=Context)
    messages: list[Line] = Field(default_factory=list, max_length=60)
    state: State = Field(default_factory=State)


def turn_of(body, complete, now):
    """The answer to the caller's last line, or the opening when nothing was said yet."""
    spec, began = body.agent, time.monotonic()
    prompt = compose(spec, body.business, body.context, now)
    messages = [line.model_dump() for line in body.messages]
    if messages and messages[-1]["role"] != "user":
        raise ValueError("The last line must be the caller's")
    before = body.state
    state = {
        "hours": (body.business.opens, body.business.closes, body.business.closedDays),
        "booked": {slots.start_of(t) for t in body.context.booked},
        "slot": before.slot and slots.start_of(before.slot),
        "offered": before.offered,
        # Times are only offered in place of one that was refused; without it they mean nothing.
        "others": [slots.start_of(t) for t in before.others] if before.refused else [],
        "handoff": before.handoff,
    }
    if before.refused:
        state["refused"] = slots.start_of(before.refused)
    notes = []
    if not messages:
        reply, by = disclosure.opening(spec.greeting, spec.language_code), "opening"
    else:
        decided = turn.decide_turn(messages, state, spec, now, complete)
        if isinstance(decided, turn.Say):
            reply, by = decided.text, "rules"
        else:
            notes, by = decided.notes, "model"
            sent = messages[:-1] + [turn.with_notes(messages[-1], notes)] if notes else messages
            reply = complete(prompt, sent, 200, 0.1)
    return {
        "reply": reply,
        "state": State(
            slot=state["slot"], offered=state["offered"], refused=state.get("refused"), others=state["others"], handoff=state["handoff"]
        ).model_dump(mode="json"),
        "trace": {
            "by": by,
            "notes": notes,
            "read": state.get("read"),
            "verdict": state.get("verdict"),
            "handoff": state["handoff"],
            "ms": round((time.monotonic() - began) * 1000),
        },
        "prompt": prompt,
    }
