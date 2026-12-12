"""Appointment times: 30 minute slots, open 9 AM to 9 PM India time, one booking per slot."""
from datetime import timedelta

from voice_test import IST

LENGTH = timedelta(minutes=30)
OPEN_HOUR, CLOSE_HOUR = 9, 21


def start_of(moment):
    moment = moment.astimezone(IST)
    return moment.replace(minute=moment.minute - moment.minute % 30, second=0, microsecond=0)


def is_open(slot):
    return OPEN_HOUR <= slot.hour < CLOSE_HOUR


def check(wanted, booked, now):
    """('free' | 'past' | 'closed' | 'taken', up to two other free slots after the wanted one)."""
    slot = start_of(wanted)
    if wanted < now:
        return "past", []
    if is_open(slot) and slot not in booked:
        return "free", []
    others, later = [], slot
    while len(others) < 2 and later < slot + timedelta(days=7):
        later += LENGTH
        if later > now and is_open(later) and later not in booked:
            others.append(later)
    return ("taken" if is_open(slot) else "closed"), others


# Per language: (today, tomorrow, morning, afternoon, evening, "or")
WORDS = {
    "te-IN": ("ఈరోజు", "రేపు", "ఉదయం", "మధ్యాహ్నం", "సాయంత్రం", "లేదా"),
    "hi-IN": ("आज", "कल", "सुबह", "दोपहर", "शाम", "या"),
    "en-IN": ("today", "tomorrow", "at", "at", "at", "or"),
}
TEMPLATES = {
    "te-IN": {"taken": "క్షమించండి, ఆ సమయం ఖాళీగా లేదు. {} ఖాళీగా ఉంది. మీకు ఏది కావాలి?",
              "closed": "క్షమించండి, మేము ఉదయం 9 నుండి రాత్రి 9 వరకు మాత్రమే ఉంటాము. {} ఖాళీగా ఉంది. మీకు ఏది కావాలి?"},
    "hi-IN": {"taken": "माफ़ कीजिए, वह समय खाली नहीं है। {} खाली है। आपको कौन सा चाहिए?",
              "closed": "माफ़ कीजिए, हम सुबह 9 से रात 9 बजे तक ही हैं। {} खाली है। आपको कौन सा चाहिए?"},
    "en-IN": {"taken": "Sorry, that time is not free. {} is free. Which would you like?",
              "closed": "Sorry, we are open from 9 AM to 9 PM only. {} is free. Which would you like?"},
}


def spoken(slot, language, now):
    today, tomorrow, morning, afternoon, evening, _ = WORDS[language]
    days = (slot.date() - now.date()).days
    day = today if days == 0 else tomorrow if days == 1 else f"{slot.day}/{slot.month}"
    hour = slot.hour % 12 or 12
    clock = f"{hour}:{slot.minute:02d}" if slot.minute else str(hour)
    if language == "en-IN":
        return f"{day} at {clock} {'AM' if slot.hour < 12 else 'PM'}"
    part = morning if slot.hour < 12 else afternoon if slot.hour < 16 else evening
    return f"{day} {part} {clock} " + ("గంటలకు" if language == "te-IN" else "बजे")


def reply(state, others, language, now):
    times = f" {WORDS[language][5]} ".join(spoken(slot, language, now) for slot in others)
    return TEMPLATES[language][state].format(times)


if __name__ == "__main__":
    from datetime import datetime

    now = datetime(2026, 12, 12, 15, 0, tzinfo=IST)
    at = lambda h, m=0, d=12: datetime(2026, 12, d, h, m, tzinfo=IST)
    assert check(at(16, 10), set(), now)[0] == "free"
    assert check(at(9), set(), now)[0] == "past"
    assert check(at(16), {at(16), at(16, 30)}, now) == ("taken", [at(17), at(17, 30)])
    assert check(at(20, 30), {at(20, 30)}, now) == ("taken", [at(9, d=13), at(9, 30, d=13)])
    assert check(at(22), set(), now)[0] == "closed"
    print(reply("taken", [at(16, 30), at(17)], "te-IN", now))
    print("slot checks ok")
