"""What the AI may say and how it reads times. No provider and no web server in here.

Functions that need a model take `complete(system, messages, max_tokens, temperature) -> str`.
"""
import json
import re
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
LANGUAGE_NAMES = {"te-IN": "Telugu", "hi-IN": "Hindi", "en-IN": "English"}

# Only then is it worth asking the model which time the caller wants.
TIME_WORDS = re.compile(r"\d|గంట|ఒంటి|ఉదయం|మధ్యాహ్న|సాయంత్ర|రాత్రి|రేప|వారం|वार|(?:mon|tues|wednes|thurs|fri|satur|sun)day|ఈ ?రోజ|ఇవాళ|बजे|सुबह|शाम|रात|आज|कल|o.?clock|\b[ap]\.?m\b|today|tomorrow", re.I)


TODAY = re.compile(r"ఈ ?రోజ|ఇవాళ|आज|today", re.I)
TOMORROW = re.compile(r"రేప|कल|tomorrow", re.I)
NOT = re.compile(r"కాదు|వద్దు|नहीं|\bnot\b|\bno\b", re.I)
WHICH_DAY = {
    "te-IN": "ఈరోజా, రేపా? మీకు ఏ రోజు కావాలి?",
    "hi-IN": "आज या कल? आपको किस दिन चाहिए?",
    "en-IN": "Today or tomorrow? Which day would you like?",
}


# Monday first, the same order as datetime.weekday().
WEEKDAY_NAMES = [
    re.compile(pattern, re.I)
    for pattern in (
        r"సోమ ?వార|सोमवार|monday", r"మంగళ ?వార|मंगलवार|tuesday", r"బుధ ?వార|बुधवार|wednesday",
        r"గురు ?వార|गुरुवार|thursday", r"శుక్ర ?వార|शुक्रवार|friday", r"శని ?వార|शनिवार|saturday",
        r"ఆది ?వార|रविवार|sunday",
    )
]


def named_day(line, now):
    """The date a line names, or None if it names no day or more than one. Code works it out, not the model."""
    days = [now.date()] if TODAY.search(line) else []
    if TOMORROW.search(line):
        days.append(now.date() + timedelta(days=1))
    days += [now.date() + timedelta(days=(i - now.weekday()) % 7) for i, name in enumerate(WEEKDAY_NAMES) if name.search(line)]
    return days[0] if len(days) == 1 else None


def both_days(line):
    """The caller named today and tomorrow without saying which one they do not want."""
    return bool(TODAY.search(line) and TOMORROW.search(line) and not NOT.search(line))


TIME_PASSED = {
    "te-IN": "క్షమించండి, ఆ సమయం ఇప్పటికే దాటిపోయింది. తర్వాత ఏ సమయం కావాలో చెప్పగలరా?",
    "hi-IN": "माफ़ कीजिए, वह समय निकल चुका है। आप बाद का कौन सा समय चाहेंगे?",
    "en-IN": "Sorry, that time has already passed. What later time would you like?",
}


# Words that show the caller picked one of the times we offered.
CHOSE = re.compile(r"\d|గంట|మొదట|రెండ|बजे|पहल|दूसर|o.?clock|first|second", re.I)


def asked_time(history, now, complete):
    """The date and time the caller wants now, or None. The model only reads it; code compares it."""
    system = (
        f"Today is {now:%A}, {now:%Y-%m-%d}. Tomorrow is {now + timedelta(days=1):%Y-%m-%d}. "
        f"Coming days: {', '.join(f'{now + timedelta(days=i):%A %Y-%m-%d}' for i in range(2, 8))}. "
        "Read the whole phone conversation and work out the appointment or callback day and time the caller wants now. "
        "Combine what they said in different messages, for example a time said earlier and a day said later. "
        "Later corrections replace earlier words. "
        "A time the assistant offered counts only if the caller then clearly chooses it, by saying that time or yes; "
        "otherwise keep the time the caller asked for. Naming only a day does not choose an offered time. "
        "If they said both today and tomorrow without choosing, use today. If no day was ever said, use today. "
        "Without am or pm, hours 1 to 7 mean afternoon or evening. "
        'Answer with only JSON like {"date": "YYYY-MM-DD", "time": "HH:MM"} in 24 hour form. '
        "If the caller never gave a clock time, answer {}."
    )
    lines = [f"{'Caller' if m['role'] == 'user' else 'Assistant'}: {m['content']}" for m in history[-12:]]
    transcript = "\n".join(lines)
    # The model sometimes answers {} although a time was given, so ask again when a number was said.
    attempts = 3 if re.search(r"\d", transcript) else 1
    for _ in range(attempts):
        found = re.search(r"\{.*?\}", complete(system, [{"role": "user", "content": transcript}], 60, 0), re.S)
        try:
            data = json.loads(found.group())
            wanted = datetime.strptime(f"{data['date']} {data['time']}", "%Y-%m-%d %H:%M").replace(tzinfo=IST)
            # A day the caller just named wins over the model's reading.
            day = named_day(history[-1]["content"], now)
            if day:
                wanted = wanted.replace(year=day.year, month=day.month, day=day.day)
                if day == now.date() and wanted < now and not TODAY.search(history[-1]["content"]):
                    wanted += timedelta(days=7)  # "Saturday" said on a Saturday, after that time
            return wanted
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
    return None


def system_prompt(instructions, language, now):
    return (
        f"You are an AI assistant on a phone call. Speak only natural, everyday {LANGUAGE_NAMES[language]}. "
        "Reply in one or two short sentences with no lists, symbols or emojis. Ask one question at a time. "
        "Never say something is booked or sent; say you have noted it and the team will confirm. "
        f"Say that once, not after every answer. It is now {now:%A %d %B %Y, %I:%M %p} in India. "
        "Do not say whether a time has passed or is free; the system does that.\n\n"
        f"Your job:\n{instructions}\n\n"
        "Most important rules:\n"
        "1. A detail the caller has given is settled. Never ask for it again, even if their next words are unclear.\n"
        "2. After 'yes' or 'hmm', move forward; never go back to an earlier question.\n"
        "3. If you are asked something you do not know, say the team will tell them, and stop there.\n"
        "4. When the caller says there is nothing else, only thank them and say goodbye.\n"
        "5. If you did not clearly understand the caller, say what you heard and ask them to confirm; never guess.\n"
        "6. If the caller asks something in the middle, answer that first, then continue the step you were on.\n"
        "7. Never invent free times. The system tells the caller which times are free.\n"
        "8. Never say or suggest you are a human. If asked, say you are an AI assistant."
    )


# What a model writes when it has nothing, though told to leave the detail out.
NO_ANSWER = {
    "", "-", "na", "n/a", "none", "null", "unknown", "declined", "refused", "not mentioned", "not provided", "not said",
    "not given", "not specified", "not stated", "not shared", "not answered", "not available", "did not say",
}


INTENTS = ("Booking", "Enquiry", "Complaint", "Not interested", "Other")
SENTIMENTS = ("Positive", "Neutral", "Negative")


def one_of(value, allowed):
    """The model's word, spelled as in the list, or None when it is not one of them."""
    return next((item for item in allowed if isinstance(value, str) and value.strip().lower() == item.lower()), None)


def summarize(request, complete):
    lines = [f"{'AI' if m.get('speaker') == 'AI' else 'Caller'}: {str(m.get('text', ''))[:1000]}" for m in request.get("transcript", [])[-60:]]
    system = (
        "Summarise this phone call for the business owner in simple English. Answer with only JSON: "
        '{"outcome": "a few words", "summary": "two short sentences", "fields": {"detail name": "value"}, '
        '"intent": "what the caller wanted", "sentiment": "how the caller felt", "score": 0}. '
        f"intent is one of: {', '.join(INTENTS)}. sentiment is one of: {', '.join(SENTIMENTS)}. "
        "score is a whole number from 0 to 100 for how well the AI handled the call: it answered what was asked, "
        "did not repeat itself and did its job. "
        "Say the caller chose or booked a time only if the caller's own words choose it; a time the AI only offered is not chosen. "
        "Name each detail in fields exactly as it is written in the list, without translating it. "
        f"In fields use only details the caller actually said; leave out a detail that was not said. List: {str(request.get('collect', ''))[:2000]}"
    )
    text = complete(system, [{"role": "user", "content": "\n".join(lines)}], 500, 0)
    found = re.search(r"\{.*\}", text, re.S)
    try:
        data = json.loads(found.group())
        fields = [{"label": str(k)[:80], "value": str(v)[:200]} for k, v in dict(data.get("fields") or {}).items()
                  if v and str(v).strip().lower().strip(".") not in NO_ANSWER]
        score = data.get("score")
        return {"outcome": str(data["outcome"])[:160], "summary": str(data["summary"])[:1000], "fields": fields,
                "intent": one_of(data.get("intent"), INTENTS), "sentiment": one_of(data.get("sentiment"), SENTIMENTS),
                "score": score if type(score) is int and 0 <= score <= 100 else None}
    except (AttributeError, KeyError, TypeError, ValueError):
        raise RuntimeError("Could not make a summary. Try End call again.") from None
