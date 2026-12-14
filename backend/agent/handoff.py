"""When a call should go to a person. Plain word rules, so the same words always do the same.

There is no live transfer: the call is noted and a team member calls back.
"""
import re

ASKED = "asked for a person"

# Said when the business wrote no message of its own.
PROMISE = {
    "te-IN": "సరే, మా టీమ్ సభ్యులు మీకు తిరిగి కాల్ చేస్తారు.",
    "hi-IN": "ठीक है, हमारी टीम का कोई सदस्य आपको वापस कॉल करेगा।",
    "en-IN": "Alright, someone from our team will call you back.",
}

# Speech recognition may write an English word in its own script, so both are listed.
PEOPLE = r"(?:person|human|someone|somebody|agent|staff|manager|representative|receptionist|team member|owner|doctor)"
# Only words that ask for it. "I spoke to your staff" and "I will talk to someone" are not requests.
WANTS = [
    re.compile(pattern, re.I)
    for pattern in (
        rf"\b(?:talk|speak|connect|transfer|put me through)\b(?![^.?!,]{{0,30}}\b(?:my|our|his|her|their)\b)[^.?!,]{{0,30}}\b{PEOPLE}\b",
        r"\b(?:person|human)\b[^.?!,]{0,20}\bi (?:can )?(?:talk|speak) (?:to|with)\b",
        r"\b(?:i (?:want|need)|give me|get me|can i (?:have|get))\b[^.?!,]{0,12}\b(?:real |actual |live )?(?:person|human)\b",
        r"(?:इंसान|आदमी|व्यक्ति|किसी|स्टाफ़?|मैनेजर|पर्सन|कर्मचारी|ह्यूमन|एजेंट|डॉक्टर|\b(?:person|human|staff|manager)\b)[^.?!।,]{0,14}से[^.?!।,]{0,12}"
        r"(?:कनेक्ट|बात\s*(?:करनी|करना (?:है|चाहता|चाहती|था)|करवा|करा(?:इ|ओ|एं|एँ|ना| द)|करने (?:दीजिए|दो)|कर सक|हो सकत|कीजिए))",
        r"(?:इंसान|पर्सन|ह्यूमन|मैनेजर)[^.?!।,]{0,6}चाहिए",
        r"(?:మనిషి|వ్యక్తి|ఎవరి|స్టాఫ్|మేనేజర్|పర్సన్|సిబ్బంది|హ్యూమన్|ఏజెంట్|డాక్టర్|\b(?:person|human|staff|manager)\b)[^.?!,]{0,20}"
        r"(?:మాట్లాడ(?:ాలి|ాలని|ాలను|ించ|వచ్చ|గలన|నివ్వ|్)|మాట్లాడొచ్చ|కనెక్ట్)",
        r"(?:మనిషి|పర్సన్|హ్యూమన్|మేనేజర్)[^.?!,]{0,6}కావాలి",
    )
]
# A refusal in the same part of the sentence. English puts it just before, Hindi and Telugu around or after.
NOT_BEFORE = re.compile(r"(?:\b(?:don'?t|do not|not)(?: want| need| have| like| going)?(?: to)?|\bno need(?: to)?|\bnever)\s*$", re.I)
# The caller speaking of what they did or will do themselves.
OWN_PLAN = re.compile(r"\b(?:i'?ll|i will|i had|i have|i already)\b[^.?!,]{0,20}$", re.I)
NOT_AFTER = re.compile(r"^[^.?!।,]{0,25}?(?:नहीं|मत\b|వద్దు|అవసరం లేదు|అక్కర్లేదు)")
NOT_INSIDE = re.compile(r"नहीं|వద్దు|అవసరం లేదు|అక్కర్లేదు")


def wants_person(line):
    for pattern in WANTS:
        for found in pattern.finditer(line):
            before = line[: found.start()]
            if not (
                NOT_BEFORE.search(before) or OWN_PLAN.search(before)
                or NOT_INSIDE.search(found.group()) or NOT_AFTER.search(line[found.end() :])
            ):
                return True
    return False


# Devanagari and Telugu letters and vowel signs, which \w does not fully cover. The danda is punctuation.
INDIC = "\u0900-\u0963\u0966-\u097F\u0C00-\u0C7F"
HINDI_PLURALS = "(?:ें|ों|ओं|एं|एँ|याँ|यां|यों)?"


def says(topic, line):
    """A topic is a whole word, plurals too. Telugu joins endings to a word, so there the start is enough."""
    if topic.isascii():
        pattern = rf"(?<!\w){re.escape(topic)}(?:e?s)?(?!\w)"
    elif re.search("[\u0900-\u097F]", topic):
        pattern = rf"(?<![{INDIC}]){re.escape(topic)}{HINDI_PLURALS}(?![{INDIC}])"
    else:
        pattern = rf"(?<![{INDIC}]){re.escape(topic)}"
    return bool(re.search(pattern, line, re.I))


def reason(lines, handoff):
    """Why these words of the caller need a person, or None."""
    if handoff.onRequest and any(wants_person(line) for line in lines):
        return ASKED
    for topic in handoff.topics:
        if len(topic) > 1 and any(says(topic, line) for line in lines):
            return f"topic: {topic}"
    return None
