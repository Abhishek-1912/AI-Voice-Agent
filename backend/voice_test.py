"""Throwaway voice test: talk to the AI in the browser. Needs only Python and a Sarvam key in .env.

Run:  python3 voice_test.py    then open http://localhost:8765
"""
import base64
import hmac
import json
import re
import ssl
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
PORT = 8765
API = "https://api.sarvam.ai"
MAX_AUDIO_BYTES = 2_000_000
IST = timezone(timedelta(hours=5, minutes=30))
ALLOWED_HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}

LANGUAGES = {
    "te-IN": ("Telugu", "నమస్కారం, నేను AI అసిస్టెంట్‌ని. మీకు ఎలా సహాయం చేయగలను?"),
    "hi-IN": ("Hindi", "नमस्ते, मैं एक AI असिस्टेंट हूँ। मैं आपकी क्या मदद कर सकती हूँ?"),
    "en-IN": ("English", "Hello, I am an AI assistant. How can I help you?"),
}


def read_env(wanted):
    env = HERE / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == wanted:
                return value.strip().strip("\"'")
    return ""


def tls_context():
    context = ssl.create_default_context()
    # python.org builds on macOS may have no certificates of their own.
    if not context.cert_store_stats()["x509_ca"] and Path("/etc/ssl/cert.pem").exists():
        context.load_verify_locations("/etc/ssl/cert.pem")
    return context


KEY = read_env("SARVAM_API_KEY")
SERVICE_SECRET = read_env("VOICE_SERVICE_SECRET")
TLS = tls_context()


def sarvam(path, data, content_type):
    request = urllib.request.Request(
        API + path, data=data, headers={"api-subscription-key": KEY, "Content-Type": content_type}
    )
    try:
        with urllib.request.urlopen(request, timeout=60, context=TLS) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Sarvam {path} failed ({error.code}): {error.read().decode(errors='replace')[:300]}")


def speech_to_text(audio, mime, language):
    boundary = uuid.uuid4().hex
    extension = "mp4" if "mp4" in mime else "mp3" if "mpeg" in mime else "webm"
    body = b""
    for name, value in (("model", "saaras:v4"), ("language_code", language), ("mode", "transcribe")):
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
    body += (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="speech.{extension}"\r\n'
        f"Content-Type: {mime.split(';')[0]}\r\n\r\n"
    ).encode() + audio + f"\r\n--{boundary}--\r\n".encode()
    return sarvam("/speech-to-text", body, f"multipart/form-data; boundary={boundary}")["transcript"]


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


def complete(system, messages, max_tokens, temperature):
    payload = {
        "model": "sarvam-105b-conversations",
        "messages": [{"role": "system", "content": system}] + messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    result = sarvam("/v1/chat/completions", json.dumps(payload).encode(), "application/json")
    return (result["choices"][0]["message"]["content"] or "").strip()


def asked_time(history, now):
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
        f"You are an AI assistant on a phone call. Speak only natural, everyday {LANGUAGES[language][0]}. "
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
        "7. Never invent free times. The system tells the caller which times are free."
    )


def reply_to(instructions, history, language):
    now = datetime.now(IST)
    wanted = asked_time(history, now) if TIME_WORDS.search(history[-1]["content"]) else None
    if wanted and wanted < now:
        return TIME_PASSED[language]
    return complete(system_prompt(instructions, language, now), history, 200, 0.1)


def summarize(request):
    lines = [f"{'AI' if m.get('speaker') == 'AI' else 'Caller'}: {str(m.get('text', ''))[:1000]}" for m in request.get("transcript", [])[-60:]]
    system = (
        "Summarise this phone call for the business owner in simple English. Answer with only JSON: "
        '{"outcome": "a few words", "summary": "two short sentences", "fields": {"detail name": "value"}}. '
        "Say the caller chose or booked a time only if the caller's own words choose it; a time the AI only offered is not chosen. "
        f"In fields use only details the caller actually said; leave out a detail that was not said. List: {str(request.get('collect', ''))[:500]}"
    )
    text = complete(system, [{"role": "user", "content": "\n".join(lines)}], 500, 0)
    found = re.search(r"\{.*\}", text, re.S)
    try:
        data = json.loads(found.group())
        fields = [{"label": str(k)[:80], "value": str(v)[:200]} for k, v in dict(data.get("fields") or {}).items()
                  if v and str(v).strip().lower() not in ("not mentioned", "not provided", "not said", "unknown", "none", "n/a")]
        return {"outcome": str(data["outcome"])[:160], "summary": str(data["summary"])[:1000], "fields": fields}
    except (AttributeError, KeyError, TypeError, ValueError):
        raise RuntimeError("Could not make a summary. Try End call again.")


def text_to_speech(text, language):
    payload = {
        "text": text[:2500],
        "language_code": language,
        "model": "bulbul:v3",
        "speaker": "priya",
        "output_audio_codec": "mp3",
    }
    return sarvam("/text-to-speech", json.dumps(payload).encode(), "application/json")["audios"][0]


def turn(request):
    language = request.get("language")
    if language not in LANGUAGES:
        raise ValueError("Unknown language")
    timings = {}

    def timed(name, function, *args):
        start = time.monotonic()
        value = function(*args)
        timings[name] = round(time.monotonic() - start, 1)
        return value

    if not request.get("audio"):  # start of the call
        greeting = str(request.get("greeting") or "")[:400] or LANGUAGES[language][1]
        return {"reply": greeting, "audio": text_to_speech(greeting, language), "timings": {}}

    audio = base64.b64decode(request["audio"])
    heard = timed("listen", speech_to_text, audio, str(request.get("mime", "audio/webm")), language).strip()
    if not heard:
        raise ValueError("I could not hear any words. Try again, closer to the microphone.")
    history = [
        {"role": m["role"], "content": str(m["content"])[:2000]}
        for m in request.get("history", [])[-12:]
        if m.get("role") in ("user", "assistant")
    ] + [{"role": "user", "content": heard}]
    reply = timed("think", reply_to, str(request.get("instructions", ""))[:4000], history, language)
    if not reply:
        raise RuntimeError("The AI model returned an empty reply.")
    return {"heard": heard, "reply": reply, "audio": timed("speak", text_to_speech, reply, language), "timings": timings}


class Handler(BaseHTTPRequestHandler):
    def send(self, status, body, content_type="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path != "/":
            return self.send(404, {"error": "Not found"})
        self.send(200, (HERE / "voice_test.html").read_bytes(), "text/html; charset=utf-8")

    def do_POST(self):
        # Only this page may call us, so another website cannot spend Sarvam credits.
        host = self.headers.get("Host", "")
        from_test_page = self.path == "/turn" and self.headers.get("Origin") == f"http://{host}"
        from_app = self.path in ("/service-turn", "/service-summary") and bool(SERVICE_SECRET) and hmac.compare_digest(
            self.headers.get("X-Voice-Secret", "").encode(), SERVICE_SECRET.encode()
        )
        if host not in ALLOWED_HOSTS or not (from_test_page or from_app):
            return self.send(403, {"error": "Not allowed"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_AUDIO_BYTES * 2:
                raise ValueError("Recording is too long")
            handle = summarize if self.path == "/service-summary" else turn
            self.send(200, handle(json.loads(self.rfile.read(length))))
        except Exception as error:  # show the reason on the test page
            self.send(500, {"error": str(error)})


if __name__ == "__main__":
    if not KEY:
        raise SystemExit("SARVAM_API_KEY is empty. Put your key in backend/.env")
    print(f"Open http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
