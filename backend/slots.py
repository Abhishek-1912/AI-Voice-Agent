"""Appointment times: 30 minute slots inside the business hours (India time), one booking per slot."""
from datetime import timedelta

from rules import IST

LENGTH = timedelta(minutes=30)
# Opening and closing in minutes after midnight, then weekly holidays as bits (Monday = 1 ... Sunday = 64).
DEFAULT_HOURS = (9 * 60, 21 * 60, 0)


def start_of(moment):
    moment = moment.astimezone(IST)
    return moment.replace(minute=moment.minute - moment.minute % 30, second=0, microsecond=0)


def is_holiday(slot, hours):
    return bool(hours[2] & (1 << slot.weekday()))


def is_open(slot, hours):
    start = slot.hour * 60 + slot.minute
    return not is_holiday(slot, hours) and hours[0] <= start and start + 30 <= hours[1]


def check(wanted, booked, now, hours=DEFAULT_HOURS):
    """('free' | 'past' | 'holiday' | 'closed' | 'taken', up to two other free slots)."""
    slot = start_of(wanted)
    if wanted < now:
        return "past", []
    if is_open(slot, hours) and slot not in booked:
        return "free", []
    others, later = [], slot
    # Nothing left later that day (for example they asked after closing): offer that day's last free times.
    same_day = [slot.replace(hour=m // 60, minute=m % 60) for m in range(hours[0], hours[1] - 29, 30)]
    free = [t for t in same_day if t > now and t not in booked and is_open(t, hours)]
    if free and free[-1] < slot:
        return ("taken" if is_open(slot, hours) else "closed"), free[-2:]
    state = "holiday" if is_holiday(slot, hours) else "taken" if is_open(slot, hours) else "closed"
    if state == "holiday":
        later = slot + timedelta(days=1) - LENGTH  # start from the same time on the next day
    while len(others) < 2 and later < slot + timedelta(days=8):
        later += LENGTH
        if later > now and is_open(later, hours) and later not in booked:
            others.append(later)
    return state, others


# Per language: (today, tomorrow, morning, afternoon, evening, "or", night)
WORDS = {
    "te-IN": ("ఈరోజు", "రేపు", "ఉదయం", "మధ్యాహ్నం", "సాయంత్రం", "లేదా", "రాత్రి"),
    "hi-IN": ("आज", "कल", "सुबह", "दोपहर", "शाम", "या", "रात"),
    "en-IN": ("today", "tomorrow", "at", "at", "at", "or", "at"),
}
WEEKDAYS = {
    "te-IN": ("సోమవారం", "మంగళవారం", "బుధవారం", "గురువారం", "శుక్రవారం", "శనివారం", "ఆదివారం"),
    "hi-IN": ("सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"),
    "en-IN": ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"),
}
TEMPLATES = {
    "te-IN": {"holiday": "క్షమించండి, ఆ రోజు మాకు సెలవు. {} ఖాళీగా ఉంది. మీకు ఏది కావాలి?",
              "taken": "క్షమించండి, ఆ సమయం ఖాళీగా లేదు. {} ఖాళీగా ఉంది. మీకు ఏది కావాలి?",
              "closed": "క్షమించండి, మేము {opens} నుండి {closes} వరకు మాత్రమే ఉంటాము. {} ఖాళీగా ఉంది. మీకు ఏది కావాలి?"},
    "hi-IN": {"holiday": "माफ़ कीजिए, उस दिन हमारी छुट्टी है। {} खाली है। आपको कौन सा चाहिए?",
              "taken": "माफ़ कीजिए, वह समय खाली नहीं है। {} खाली है। आपको कौन सा चाहिए?",
              "closed": "माफ़ कीजिए, हम {opens} से {closes} बजे तक ही हैं। {} खाली है। आपको कौन सा चाहिए?"},
    "en-IN": {"holiday": "Sorry, we are closed that day. {} is free. Which would you like?",
              "taken": "Sorry, that time is not free. {} is free. Which would you like?",
              "closed": "Sorry, we are open from {opens} to {closes} only. {} is free. Which would you like?"},
}


def clock(minute, language):
    """A time of day as it is said, for example "సాయంత్రం 5:30"."""
    _, _, morning, afternoon, evening, _, night = WORDS[language]
    hour = minute // 60 % 24
    text = f"{hour % 12 or 12}:{minute % 60:02d}" if minute % 60 else str(hour % 12 or 12)
    if language == "en-IN":
        return f"{text} {'AM' if hour < 12 else 'PM'}"
    part = morning if hour < 12 else afternoon if hour < 16 else evening if hour < 20 else night
    return f"{part} {text}"


def spoken(slot, language, now):
    today, tomorrow = WORDS[language][:2]
    days = (slot.date() - now.date()).days
    day = today if days == 0 else tomorrow if days == 1 else WEEKDAYS[language][slot.weekday()] if days < 7 else f"{slot.day}/{slot.month}"
    said = clock(slot.hour * 60 + slot.minute, language)
    if language == "en-IN":
        return f"{day} at {said}"
    return f"{day} {said} " + ("గంటలకు" if language == "te-IN" else "बजे")


def reply(state, others, language, now, hours=DEFAULT_HOURS):
    times = f" {WORDS[language][5]} ".join(spoken(slot, language, now) for slot in others)
    return TEMPLATES[language][state].format(times, opens=clock(hours[0], language), closes=clock(hours[1], language))


if __name__ == "__main__":
    from datetime import datetime

    now = datetime(2026, 12, 12, 15, 0, tzinfo=IST)

    def at(h, m=0, d=12):
        return datetime(2026, 12, d, h, m, tzinfo=IST)

    assert check(at(16, 10), set(), now)[0] == "free"
    assert check(at(9), set(), now)[0] == "past"
    assert check(at(16), {at(16), at(16, 30)}, now) == ("taken", [at(17), at(17, 30)])
    assert check(at(20, 30), {at(20, 30)}, now) == ("taken", [at(19, 30), at(20)])
    assert check(at(22, d=13), set(), now) == ("closed", [at(20, d=13), at(20, 30, d=13)])
    assert check(at(7, d=13), set(), now) == ("closed", [at(9, d=13), at(9, 30, d=13)])
    assert check(at(22), set(), now)[0] == "closed"
    ten_to_six = (600, 1080, 0)
    no_sunday = (540, 1260, 64)  # 13 December 2026 is a Sunday
    assert check(at(16, d=13), set(), now, no_sunday) == ("holiday", [at(16, d=14), at(16, 30, d=14)])
    assert check(at(22), set(), now, no_sunday) == ("closed", [at(20), at(20, 30)])
    assert check(at(16, d=14), set(), now, no_sunday)[0] == "free"
    for language in WORDS:
        print(reply("holiday", [at(16, d=14)], language, now, no_sunday))
    assert check(at(18), set(), now, ten_to_six)[0] == "closed"
    assert check(at(17, 30), set(), now, ten_to_six)[0] == "free"
    for language in WORDS:
        print(reply("taken", [at(16, 30), at(17)], language, now))
        print(reply("closed", [at(10, d=13)], language, now, ten_to_six))
    print("slot checks ok")
