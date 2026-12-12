"""Developer tool, not part of the product: talk to the AI turn by turn in the browser, to try prompts.

Run from backend/:  .venv/bin/python devtools/voice_test.py    then open http://localhost:8765
It has no login and spends Sarvam credits, so it listens on this computer only.
"""
import base64
import json
import sys
import time
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

import providers
import rules
from providers import sarvam

PORT = 8765
MAX_AUDIO_BYTES = 2_000_000
ALLOWED_HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
GREETINGS = {
    "te-IN": "నమస్కారం, నేను AI అసిస్టెంట్‌ని. మీకు ఎలా సహాయం చేయగలను?",
    "hi-IN": "नमस्ते, मैं एक AI असिस्टेंट हूँ। मैं आपकी क्या मदद कर सकती हूँ?",
    "en-IN": "Hello, I am an AI assistant. How can I help you?",
}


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
    return sarvam.request("/speech-to-text", body, f"multipart/form-data; boundary={boundary}")["transcript"]


def reply_to(instructions, history, language):
    now = datetime.now(rules.IST)
    complete = providers.load("llm").complete
    wanted = rules.asked_time(history, now, complete) if rules.TIME_WORDS.search(history[-1]["content"]) else None
    if wanted and wanted < now:
        return rules.TIME_PASSED[language]
    return complete(rules.system_prompt(instructions, language, now), history, 200, 0.1)


def text_to_speech(text, language):
    payload = {
        "text": text[:2500],
        "language_code": language,
        "model": "bulbul:v3",
        "speaker": "priya",
        "output_audio_codec": "mp3",
    }
    return sarvam.request("/text-to-speech", json.dumps(payload).encode(), "application/json")["audios"][0]


def turn(request):
    language = request.get("language")
    if language not in GREETINGS:
        raise ValueError("Unknown language")
    timings = {}

    def timed(name, function, *args):
        start = time.monotonic()
        value = function(*args)
        timings[name] = round(time.monotonic() - start, 1)
        return value

    if not request.get("audio"):  # start of the call
        greeting = str(request.get("greeting") or "")[:400] or GREETINGS[language]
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
        if host not in ALLOWED_HOSTS or self.path != "/turn" or self.headers.get("Origin") != f"http://{host}":
            return self.send(403, {"error": "Not allowed"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_AUDIO_BYTES * 2:
                raise ValueError("Recording is too long")
            self.send(200, turn(json.loads(self.rfile.read(length))))
        except Exception as error:  # show the reason on the test page
            self.send(500, {"error": str(error)})


if __name__ == "__main__":
    if not sarvam.api_key():
        raise SystemExit("SARVAM_API_KEY is empty. Put your key in backend/.env")
    print(f"Open http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
