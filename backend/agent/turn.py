"""What to do with one thing the caller said: answer it ourselves, or let the model answer with notes.

Used by the voice call, and later by the text test, so both follow the same rules.
"""
from dataclasses import dataclass, field

import rules
import slots
from agent import handoff
from logs import event


@dataclass
class Say:
    """Said as written, without the model."""

    text: str


@dataclass
class Ask:
    """The model answers, told these things."""

    notes: list = field(default_factory=list)


def with_notes(message, notes):
    """A copy of the caller's line telling the model what the rules found. It is never saved."""
    return {**message, "content": f'{message["content"]}\n\n[System note, not said by the caller: {" ".join(notes)}]'}


def decide_turn(history, state, spec, now, complete):
    """state belongs to the call (slot, booked, hours, refused, others, offered, handoff) and is updated here."""
    offered, state["offered"] = state.get("offered", False), False
    said = []  # everything the caller said since we last spoke
    for message in reversed(history):
        if message["role"] != "user":
            break
        said.append(message["content"])
    # Asking for a person comes before anything else, a time being checked included.
    why = spec.handoff.enabled and said and handoff.reason(said, spec.handoff)
    if why and (why == handoff.ASKED or not state.get("handoff")):
        state["handoff"] = state.get("handoff") or why
        return Say(spec.handoff.message or handoff.PROMISE[spec.language_code])
    if not spec.capabilities.booking:
        return Ask()
    language = spec.language_code
    said_time = bool(history) and bool(rules.TIME_WORDS.search(history[-1]["content"]))
    if not (history and history[-1]["role"] == "user" and (offered or said_time)):
        return Ask()
    line = history[-1]["content"]
    try:
        wanted = rules.asked_time(history, now, complete)
    except Exception as error:
        event("time_check.failed", "WARNING", error=type(error).__name__)
        wanted = None
    # The caller named no day, so keep the day we were already talking about.
    if wanted and not rules.named_day(line, now):
        others = state.get("others", []) if offered else []
        days = {slot.date() for slot in others} or ({state["slot"].date()} if state["slot"] else set())
        if len(days) == 1 and not (rules.TODAY.search(line) or rules.TOMORROW.search(line)):
            day = days.pop()
            wanted = wanted.replace(year=day.year, month=day.month, day=day.day)
    # We offered other times; unless the caller picked one, they still want what they asked for.
    if wanted and slots.start_of(wanted) in state.get("others", []) and not rules.CHOSE.search(line):
        wanted = state["refused"].replace(year=wanted.year, month=wanted.month, day=wanted.day)
    # Do not repeat a refusal when the caller has moved on to something else.
    if not (wanted and (said_time or wanted != state.get("refused"))):
        return Ask()
    if rules.both_days(line):
        state["offered"] = True
        state["slot"] = None
        return Say(rules.WHICH_DAY[language])
    verdict, others = slots.check(wanted, state["booked"], now, state["hours"])
    # For the test screen: the time the rules read, and what they found.
    state["read"], state["verdict"] = slots.start_of(wanted).isoformat(), verdict
    if verdict != "free":
        state["refused"], state["slot"], state["others"] = wanted, None, others
        if verdict == "past":
            return Say(rules.TIME_PASSED[language])
        state["offered"] = True
        return Say(slots.reply(verdict, others, language, now, state["hours"]))
    state["slot"] = slots.start_of(wanted)
    return Ask([
        f"The caller wants {slots.spoken(state['slot'], language, now)} and it is free. "
        "Use exactly this day and time. Say you have noted it and the team will confirm."
    ])
