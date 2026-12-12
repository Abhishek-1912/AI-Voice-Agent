# Deployment

Three parts: the website (Next.js), the voice service (Python) and PostgreSQL 16.

## Run everything with Docker

    sh scripts/make-secrets.sh                  # creates ./secrets (not in Git)
    # put your Sarvam key in secrets/sarvam_api_key
    docker compose up -d --build

The website is on http://localhost:3000 and only this computer can reach it. Database upgrades run first, by
themselves (`migrate` service).

This setup is for checking the product. **Call audio from a browser does not get through Docker's private
network.** For real calls on a Linux server add the second file:

    docker compose -f docker-compose.yml -f docker-compose.linux.yml up -d --build

This has been tried with a real audio call, but only with the caller on the same machine (Docker Desktop's Linux
machine and GitHub's Linux runner). **Voice calling is not proven for production.** Check the files yourself with
`python3 scripts/check_docker_call.py` (uses ports 3000 and 8766, fakes speech, removes what it made).

## Call audio on a server

Audio is WebRTC: UDP straight between the caller's browser and the voice service. It does not pass through the
website or a reverse proxy.

1. The server needs a public IP address. The voice service finds it with a public STUN server (Google's), so it
   also needs outbound UDP.
2. Firewall: allow inbound UDP on the ephemeral ports (normally 32768-60999). The ports are chosen per call and
   cannot be narrowed by a setting yet.
3. Firewall: allow the website container to reach port 8766 on the server's Docker bridge (172.17.0.1). `ufw`
   blocks this by default: `ufw allow from 172.16.0.0/12 to 172.17.0.1 port 8766 proto tcp`
4. Never open port 8766 to the internet.
5. If `docker0` on your server is not 172.17.0.1, change `VOICE_HOST` in `docker-compose.linux.yml`.

### TURN (needed before real customers)

Some networks (office firewalls, some mobile and public Wi-Fi) block direct UDP. Those callers get no audio
without a TURN relay. **The code does not support TURN yet**: neither the browser nor the voice service is given
a list of ICE servers. What is needed:

* a TURN server such as coturn on a public address, or a paid TURN service;
* UDP and TCP 3478, plus TLS on 443 for the strictest networks, and its relay UDP range open;
* short-lived per-call usernames and passwords (never one fixed password in the web page);
* code: pass the same ICE server list to the browser's `RTCPeerConnection` and to the voice service.

### Test before calling it ready

With HTTPS on your domain, make a call from: mobile data, home Wi-Fi, an office network and a phone hotspot.
Check both directions, interruption, and that the call is saved after closing the tab.

## Before real customers

1. A domain, with HTTPS from a reverse proxy (Caddy or nginx) in front of the website. The microphone only works
   on HTTPS. Set `PUBLIC_URL` to the https address.
2. The proxy must set `X-Forwarded-For` itself and drop what the client sent: login limits depend on it.
3. Email: see below.
4. Backups of the database and the `voice` volume (recordings), and a tested restore.

## Email (Resend)

1. Create a Resend account and verify your domain there (it gives DNS records to add).
2. Create an API key that may only send email.
3. Set `RESEND_API_KEY` and `MAIL_FROM` (an address on that domain) in `frontend/.env.local`, or for Docker in
   the shell or a `.env` file beside `docker-compose.yml`. Never commit either file.
4. Check: `cd frontend && pnpm email:test you@example.com`

Sign-up confirmation, password reset and invitations then go through Resend. A refused invitation shows an error
in the app. A refused confirmation email is only logged (`mail.failed`); signing in again sends it again. With
both settings empty on your own computer, emails are written to `frontend/.mail-outbox/`. The Docker setup needs
`MAIL_OUTBOX=/tmp/mail` for that, and keeps the files inside the website container.

## Settings

| Name | Used by | Needed | Meaning |
|---|---|---|---|
| `DATABASE_URL` | website, migrations | yes | PostgreSQL address |
| `BETTER_AUTH_SECRET` | website | yes, 32+ characters | signs sessions |
| `BETTER_AUTH_URL` | website | yes | public address of the website |
| `VOICE_SERVICE_SECRET` | both | yes, 16+ characters | lets the two services trust each other |
| `VOICE_SERVICE_URL` | website | no | where the voice service is |
| `APP_URL` | voice | no | where the website is |
| `SARVAM_API_KEY` | voice | yes | speech and language provider |
| `STT_PROVIDER`, `LLM_PROVIDER`, `TTS_PROVIDER` | voice | no, `sarvam` | which adapter to use |
| `SARVAM_STT_MODEL`, `SARVAM_LLM_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_VOICE` | voice | no | model and voice |
| `VOICE_HOST`, `VOICE_PORT`, `VOICE_DATA` | voice | no | address, port, data folder |
| `RESEND_API_KEY`, `MAIL_FROM` | website | yes in production, or `MAIL_OUTBOX` | email |
| `OWNER_USER_ID` | website | no | who may see the owner page |
| `LOG_LEVEL` | voice | no, `INFO` | `DEBUG` logs what callers say: never in production |

`DATABASE_URL`, `BETTER_AUTH_SECRET`, `VOICE_SERVICE_SECRET`, `SARVAM_API_KEY` and `RESEND_API_KEY` can instead
be given as `NAME_FILE`, a path to a mounted secret. Both services check their settings at start and name what is
wrong without printing values.

## Database migrations

    node db/migrate.mjs status          # applied, pending, or CHANGED (an applied file was edited)
    node db/migrate.mjs up              # apply what is pending
    node db/migrate.mjs down --yes      # undo the newest one

Locally: `pnpm db:status`, `pnpm db:setup`, `pnpm db:rollback --yes`.

**Always back up first** (`pg_dump "$DATABASE_URL" -f backup.sql`). Rolling back removes what that migration
added, including its data:

| Migration | Rolling it back loses |
|---|---|
| `004_deletion` | the deletion records and retained minute records; refused while a deletion is unfinished |
| `003_integrity` | only the rules (links it cleared as broken stay cleared) |
| `002_organizations` | extra members, roles and invitations; fails if one person owns two businesses |
| `001_sprint0_safety` | the minutes ledger, call states and limits |
| `000_baseline` | cannot be rolled back: restore a backup |

Never edit a migration that has been applied. Add a new numbered file and its `.down.sql`.

## Deletion

Permanent deletion runs from the hourly maintenance call the voice service makes to the website, so both must be
running. See `DELETION.md`. Alert on `deletion.failed` and on `deletion.incomplete` that keeps repeating.

## Health and monitoring

| Address | Meaning |
|---|---|
| website `/api/health` | process is up |
| website `/api/health/ready` | database reachable; `voice` is `ok` or `unreachable` |
| voice `/health` | process is up |
| voice `/health/ready` | settings complete; active and unreported calls |

Both services write one JSON object per line to their output. Alert on: `request.failed`, `call.failed`,
`call.not_started`, `report.failed`, `summary.failed`, `mail.failed`, `health.database`, and `unreportedCalls`
staying above zero. No monitoring service is connected yet.
