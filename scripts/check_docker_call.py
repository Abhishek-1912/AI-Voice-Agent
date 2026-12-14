"""Starts the product with the Linux Docker files, makes one real WebRTC call through it, and removes it.

    python3 scripts/check_docker_call.py            (add --no-build to use images already built)

Speech and AI are replaced by test stand-ins. Everything else is real: containers, networking, sign-up,
the call connection, audio both ways, recording and the saved call. Caller and server are on one machine, so
this says nothing about callers on other networks.
"""
import http.cookiejar
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = "http://localhost:3000"
os.chdir(ROOT)
os.environ.update(MAIL_OUTBOX="/tmp/mail", APP_PORT="3000", PUBLIC_URL=APP)


def run(*command, check=True):
    done = subprocess.run(command, capture_output=True, text=True)
    if check and done.returncode:
        raise SystemExit(f"FAILED: {' '.join(command[:6])}\n{done.stdout[-2000:]}\n{done.stderr[-3000:]}")
    return done.stdout.strip()


files = ["docker-compose.yml", "docker-compose.linux.yml", "docker-compose.check.yml"]
# Docker Desktop (Mac, Windows) runs a Linux machine inside, where "host-gateway" points at your computer
# instead of at that machine. Point the website at Docker's bridge address, as a Linux server resolves it.
desktop = ROOT / "secrets" / "desktop.yml"
made_secrets = not (ROOT / "secrets").exists()
run("sh", "scripts/make-secrets.sh")
key = ROOT / "secrets" / "sarvam_api_key"
if not key.stat().st_size:
    key.write_text("test-only\n")
if "Docker Desktop" in run("docker", "info", "--format", "{{.OperatingSystem}}"):
    desktop.write_text("services:\n  app:\n    environment:\n      VOICE_SERVICE_URL: http://172.17.0.1:8766\n")
    files.append(str(desktop))
compose = ["docker", "compose", "-p", "vaani-check"] + [part for f in files for part in ("-f", f)]


def sql(query):
    return run(*compose, "exec", "-T", "db", "psql", "-U", "vaani", "-d", "vaani", "-Atc", query)


def check(name, ok, detail=""):
    print(f"{'ok  ' if ok else 'FAIL'} {name} {detail}".rstrip(), flush=True)
    if not ok:
        print(run(*compose, "logs", "--tail", "40", "app", "voice", check=False))
        raise SystemExit(1)


jar = http.cookiejar.CookieJar()
web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def get(path, body=None):
    request = urllib.request.Request(path if path.startswith("http") else APP + path, headers={"Origin": APP})
    if body is not None:
        request.data = json.dumps(body).encode()
        request.add_header("Content-Type", "application/json")
    with web.open(request, timeout=60) as response:
        return response.read().decode()


try:
    run(*compose, "up", "-d", "--wait", "--wait-timeout", "240", "--no-build" if "--no-build" in sys.argv else "--build")
    ready = json.loads(get("/api/health/ready"))
    check("containers healthy, website reaches the voice service", ready["voice"] == "ok" and ready["database"] == "ok", json.dumps(ready))

    check("Redis refuses anyone without its password", "NOAUTH" in run(*compose, "exec", "-T", "redis", "redis-cli", "ping", check=False))

    run(*compose, "restart", "redis")
    run(*compose, "up", "-d", "--wait", "--wait-timeout", "90", "--no-build", "redis")
    check("Redis starts again after a restart", "NOAUTH" in run(*compose, "exec", "-T", "redis", "redis-cli", "ping", check=False))

    get("/api/auth/sign-up/email", {"name": "Check", "email": "check@example.test", "password": "check-password-1", "businessName": "Check Clinic", "callbackURL": "/app"})
    mail = run(*compose, "exec", "-T", "app", "sh", "-c", "cat /tmp/mail/*")
    get(re.search(rf'{APP}/api/auth/verify-email[^"\\ ]+', mail).group(0))
    get("/app")
    insert = "insert into ai_callers (workspace_id, name, language, greeting, instructions, collect) "
    caller = sql(insert + "select id, 'Check', 'English', 'Hello.', 'Be polite', 'Name' from workspaces limit 1 returning id").split()[0]
    # A call runs a published version of the caller's settings.
    settings = json.dumps({
        "schema": 1, "name": "Check", "role": "", "language": "English", "greeting": "Hello.", "instructions": "Be polite",
        "voice": {"provider": "", "voice": "", "pace": 1}, "personality": {"tone": "", "formality": "", "notes": ""},
        "rules": {"always": [], "never": []}, "knowledge": [], "knowledgeIds": [],
        "fields": [{"key": "f1", "label": "Name", "ask": "", "required": False}],
        "capabilities": {"booking": True, "qualification": False},
        "handoff": {"enabled": False, "onRequest": False, "topics": [], "message": "", "notifyUserId": None},
        "maxCallSeconds": 600,
    })
    sql(f"insert into agent_versions (workspace_id, agent_id, number, config, draft_revision) select workspace_id, id, 1, '{settings}', 1 from ai_callers where id = {int(caller)}")
    sql(f"update ai_callers a set status = 'published', draft = v.config, published_version_id = v.id from agent_versions v where v.agent_id = a.id and a.id = {int(caller)}")
    check("sign-up, email confirmation and sign-in", bool(list(jar)))

    cookie = "; ".join(f"{c.name}={c.value}" for c in jar)
    call = {"base": APP, "cookie": cookie, "mode": "close", "hold": 8, "body": {"callerId": int(caller)}}
    out = run("docker", "run", "--rm", "--network", "host", "-v", f"{ROOT}/backend/tests:/app/tests:ro", "vaani-voice", "python", "tests/fake_browser.py", json.dumps(call))
    seen = {}
    for line in out.splitlines():
        if line.startswith("{"):
            seen.update(json.loads(line))
    check("call accepted", seen.get("status") == 200, str(seen.get("status")))
    check("WebRTC connected", seen.get("connected") is True)
    check("caller received audio", seen.get("framesHeard", 0) > 50, f"{seen.get('framesHeard')} audio frames")

    for _ in range(60):
        saved = sql(f"select state, duration_sec, processing, jsonb_array_length(transcript) from calls where id = {int(seen['callId'])}")
        if saved.split("|")[2] == "done":
            break
        time.sleep(1)
    state, seconds, processing, lines = saved.split("|")
    check("call saved with no End button", state == "COMPLETED" and int(seconds) > 0 and processing == "done", f"state={state} seconds={seconds} transcript lines={lines}")
    recordings = run(*compose, "exec", "-T", "voice", "sh", "-c", "find /data/recordings -name '*.wav' -size +10k | wc -l")
    check("recording written", int(recordings) == 1)

    run(*compose, "exec", "-T", "db-backup", "sh", "/scripts/backup.sh", "db")
    restored = run(*compose, "exec", "-T", "db-backup", "sh", "-c", 'sh /scripts/restore.sh check "$(ls /backups/db-*.dump | tail -n 1)"')
    check("database backup restores", "calls 1" in restored and "the backup restores" in restored, restored.replace("\n", ", "))
    run(*compose, "exec", "-T", "redis-backup", "sh", "/scripts/backup.sh", "redis")
    copies = run(*compose, "exec", "-T", "redis-backup", "sh", "-c", "ls /backups/redis-*.rdb | wc -l")
    check("Redis backup written", int(copies) >= 1)
    watched = run(*compose, "exec", "-T", "monitor", "node", "scripts/monitor.mjs", "--once")
    check("monitoring reports everything healthy", "nothing is wrong" in watched, watched[-400:])
finally:
    run(*compose, "down", "-v", check=False)
    desktop.unlink(missing_ok=True)
    if made_secrets:
        shutil.rmtree(ROOT / "secrets", ignore_errors=True)
