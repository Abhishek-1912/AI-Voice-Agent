# Deployment

Four parts: the website (Next.js), the voice service (Python), PostgreSQL 16 and Redis. See `ARCHITECTURE.md`.

## Run on a Mac without Docker

    brew install redis       # once; coturn and redis are also needed to run the tests
    sh start.sh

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
4. Never open ports 8766 (voice service), 6379 (Redis) or 5432 (database) to the internet.
5. If `docker0` on your server is not 172.17.0.1, change `VOICE_HOST` in `docker-compose.linux.yml`.

### TURN (needed before real customers)

Some networks (office firewalls, some mobile and public Wi-Fi) block direct UDP. Those callers get no audio
without a TURN relay. The code supports one; **you have to run it**. It was tested with coturn on one computer,
not across real networks.

1. A server with a public IP address (it may be the same machine) running coturn. The Linux Docker files include
   it (`--profile turn`, settings `PUBLIC_IP` and `TURN_SECRET`; never start it with an empty secret). By hand:

       turnserver -n --realm your-domain --use-auth-secret --static-auth-secret=LONG_RANDOM_SECRET \
         --external-ip PUBLIC_IP --min-port 49152 --max-port 65535 --no-multicast-peers

   Do not add `--allow-loopback-peers` on a server.
2. Firewall: inbound UDP and TCP 3478, and UDP 49152-65535. For the strictest networks also TLS on 443
   (`--tls-listening-port 443 --cert ... --pkey ...`, address `turns:...`).
3. Set on the voice service: `TURN_URLS=turn:your-domain:3478?transport=udp,turn:your-domain:3478?transport=tcp`,
   `TURN_SECRET` (the same secret), and `ICE_STUN_URLS=stun:your-domain:3478`.
4. Check the relay by itself: set `ICE_RELAY_ONLY=1`, make a call, then remove it.

The browser is given a username and password that expire after an hour (`TURN_TTL_SECONDS`), only when signed in.
The relay in the Docker files passes traffic **only to the server's own public address** (`PUBLIC_IP`), takes no
TCP relay requests and has limits on connections and speed. So the voice service must be reachable at that address;
for voice services on other machines add one `--allowed-peer-ip` for each. A signed-in user can still reach other
services on that public address, so keep the firewall closed to everything not meant to be public. These settings
are tested with coturn on one computer, not on a public server. If you run coturn by hand, add the same settings.

A paid TURN service with a fixed username and password works with `TURN_USERNAME` and `TURN_PASSWORD`.
The voice service uses only the first TURN address.

### Test before calling it ready

With HTTPS on your domain, make a call from: mobile data, home Wi-Fi, an office network and a phone hotspot.
Check both directions, interruption, and that the call is saved after closing the tab.

## Before real customers

1. A domain, with HTTPS from a reverse proxy (Caddy or nginx) in front of the website. The microphone only works
   on HTTPS. Set `PUBLIC_URL` to the https address.
2. The proxy must set `X-Forwarded-For` itself and drop what the client sent: login limits depend on it.
3. Email: see below.
4. Backups of the database (and of the recording bucket or the `voice` volume), and a tested restore.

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

## Redis

Holds what the voice services share while calls run: lines in use, which service runs which call, their unsent
reports (**these contain the words of the call**) and totals. Keep it private, give it a password if anything else
can reach it (`redis://:password@host:6379/0` in `REDIS_URL`), and keep `appendonly yes` so a restart keeps it.
The voice service does not start if Redis is on another machine and the address has no password.

With Docker the password is made by `scripts/make-secrets.sh` and read from `secrets/`. **On an installation made
before this**, run `sh scripts/make-secrets.sh` again (existing files are kept), then rebuild and restart with the
same files you started with. Running calls end.

    docker compose up -d --build
    docker compose -f docker-compose.yml -f docker-compose.linux.yml up -d --build    # a Linux server

To change the password, delete `secrets/redis_password`, `redis_url` and `redis_url_local`,
run the script and recreate the containers.

If Redis is down, no new calls start and `/health/ready` fails; running calls continue and are saved.

## Recordings in object storage

1. Create a **private** bucket with no public access (AWS S3 in Mumbai, Cloudflare R2, or another S3-compatible
   service), and a key that may only get, put and delete objects under `recordings/`.
2. Set `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_ENDPOINT` for services other
   than AWS. `S3_PUBLIC_ENDPOINT` only if browsers reach the storage at a different address.
3. Restart the voice service. **Recordings already on disk are uploaded**, and each local file is removed after
   the stored size matches. To keep local copies too, set `KEEP_LOCAL_RECORDINGS=1` first.
4. Add a lifecycle rule to the bucket that removes objects a few days after `RETENTION_DAYS`, as a safety net.

People play a recording through a link that works for five minutes (`SIGNED_URL_SECONDS`), given only after the
website has checked that the call is theirs. Going back to disk storage means copying the files back yourself.

## More than one voice service

Each needs its own data folder and its own `WORKER_URL` (the address the others use to reach it), the same
`REDIS_URL`, and object storage (a service does not start without it when others are running;
`ALLOW_LOCAL_RECORDINGS=1` is for tests only). The website needs only one of their addresses. `WORKER_MAX_CALLS` is the calls
one service carries (0: it only passes calls on); `TOTAL_MAX_CONCURRENT` is the limit for all together. Do not
use `docker compose --scale`: the copies would share one data folder.

## Plans and limits

| Plan | Calls at once, per business | Minutes a day, per business |
|---|---|---|
| Free | 6 | 60 |
| Growth (not on sale, capacity not tested) | 10 | 100 |
| Professional (not on sale, capacity not tested) | 25 | 250 |
| Enterprise | agreed with each business | agreed with each business |

Every call is at most 10 minutes. A running call sets aside its full length; when it ends, only the time the
caller was connected is counted. Calls at once and minutes are separate settings. The paid plans are not on sale,
and their numbers are starting values.

**No plan gets more than the servers carry.** `TOTAL_MAX_CONCURRENT` (8 unless set) limits all businesses
together, so Professional's 25 needs more voice services and a higher total, proven by a load test.
`TOTAL_DAILY_MINUTES` (300) likewise caps the minutes of all businesses together.

**Free trials get only a part of that.** A free trial is a business on the free plan that has never paid and has no
numbers of its own. Each has 1 call at a time (`TRIAL_MAX_CONCURRENT`). All of them together have 3 lines
(`TRIAL_TOTAL_MAX_CONCURRENT`) and 100 minutes a day (`TRIAL_TOTAL_DAILY_MINUTES`), so at least 5 lines and 200
minutes stay for the others. Recording a payment ends the trial at once; cancelling it starts it again. The website
logs `call.server_limit` when the shared trial share runs out.

    pnpm plan:set 12 growth        # put business 12 on a plan; there is no payment yet

### Server-wide limits and emergencies

`TOTAL_MAX_CONCURRENT` and `TOTAL_DAILY_MINUTES` are safety guards for the servers and the speech bill, not part
of any plan. They apply to every business, paying or not, so keep them above what you have sold and can serve.
The defaults suit early testing only. When one refuses a call, the caller is told it is the service's limit and
the website logs `call.server_limit`: alert on that.

| To | Change on the website | Then |
|---|---|---|
| allow more | raise the value | `docker compose up -d app` |
| stop all new calls | `TOTAL_MAX_CONCURRENT=0` | `docker compose up -d app` |

Restarting only the website leaves running calls alone; each ends by itself within the maximum call length.
Restarting the voice service ends them at once. The voice service reads `TOTAL_MAX_CONCURRENT` too, so give both
the same value when you raise it. There is no switch that works without a restart. The minutes count resets at
midnight, India time.

A business can be given its own numbers in `workspaces.max_concurrent` and `daily_minutes`, which is how
Enterprise limits are set.

## Settings

| Name | Used by | Needed | Meaning |
|---|---|---|---|
| `DATABASE_URL` | website, migrations | yes | PostgreSQL address. For Supabase see docs/SUPABASE.md |
| `DATABASE_CA_FILE` | website, migrations | no | Certificate file of a hosted database (Supabase) |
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
| `REDIS_URL` | voice | no, this machine | shared live state |
| `TOTAL_MAX_CONCURRENT`, `TOTAL_DAILY_MINUTES` | both / website | no, 8 and 300 | what the servers carry, for all businesses together |
| `TRIAL_MAX_CONCURRENT`, `TRIAL_TOTAL_MAX_CONCURRENT`, `TRIAL_TOTAL_DAILY_MINUTES` | website | no, 1, 3 and 100 | free trials, see above |
| `PLAN_<NAME>_CONCURRENCY`, `PLAN_<NAME>_DAILY_MINUTES` | website | no, see above | a plan's limits |
| `WORKER_MAX_CALLS`, `WORKER_URL`, `WORKER_ID` | voice | no | for more than one voice service |
| `ORG_CALL_STARTS_PER_MINUTE` | voice | no, 20 | stops one business flooding the service |
| `RETENTION_DAYS` | both | no, 90 | how long recordings and words are kept |
| `S3_*`, `SIGNED_URL_SECONDS`, `KEEP_LOCAL_RECORDINGS` | voice | no | object storage |
| `ICE_STUN_URLS`, `TURN_URLS`, `TURN_SECRET` | voice | before customers | reaching callers across networks |
| `PLIVO_AUTH_TOKEN`, `PLIVO_STREAM_URL` | both / voice | for phone calls | incoming calls, see `PLIVO.md` |
| `JOBS`, `JOBS_CONCURRENCY`, `JOB_MAX_ATTEMPTS`, `JOB_RETRY_SECONDS` | website | no; 3, 8 and 10 | background jobs |
| `OWNER_USER_ID` | website | no | who may see the owner page |
| `ADMIN_SKIP_TWO_STEP` | website | no | `1` skips two-step login for the owner page on a developer's own computer; ignored in production |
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
| `009_agents` | drafts, published versions and statuses of AI callers; what was live stays as each caller's settings |
| `008_hardening` | old enquiry links still being accepted, and the retry counts of waiting deletions |
| `007_invitation_sends` | the count of invitation emails sent today |
| `006_plans` | which plan each business is on |
| `005_voice_infrastructure` | the job list, call event record and measurements |
| `004_deletion` | the deletion records and retained minute records; refused while a deletion is unfinished |
| `003_integrity` | only the rules (links it cleared as broken stay cleared) |
| `002_organizations` | extra members, roles and invitations; fails if one person owns two businesses |
| `001_sprint0_safety` | the minutes ledger, call states and limits |
| `000_baseline` | cannot be rolled back: restore a backup |

Never edit a migration that has been applied. Add a new numbered file and its `.down.sql`.

## Deletion

Permanent deletion runs from the hourly maintenance call the voice service makes to the website, so both must be
running. See `DELETION.md`. Alert on `deletion.failed` and on `deletion.incomplete` that keeps repeating.

## Background jobs

Summaries, the appointment's name and the lead's note are made by jobs in the `jobs` table, run by the website. A
failed job is tried 8 times over about 20 minutes, then marked `failed` and the call shows "No summary". After
fixing the cause: `pnpm jobs:retry` (Docker: `docker compose exec app node scripts/retry-failed-jobs.mjs`, with
`DATABASE_URL_FILE` set as the app has it).

## Health and monitoring

| Address | Meaning |
|---|---|
| website `/api/health` | process is up |
| website `/api/health/ready` | database reachable; `voice` is `ok` or `unreachable`; `queue` is `stalled` if a job is 5 minutes overdue |
| website `/api/internal/metrics` | jobs by state, age of the oldest waiting (needs `X-Voice-Secret`) |
| voice `/health` | process is up |
| voice `/health/ready` | settings complete and Redis reachable; active and unreported calls, services |
| voice `/live/metrics` | calls, failures, refusals, speech/model/voice delays, load per service (needs `X-Voice-Secret`) |

The `reply` delay starts when the system decides the caller has finished, so the pause it waits for before
deciding is not included. The metrics are in the text format Prometheus reads. Both services write one JSON object per line to their output.
A monitor is included: see `RECOVERY.md`. Log events worth watching: `provider.error`, `request.failed`, `call.failed`, `call.not_started`, `report.failed`, `job.failed`, `jobs.unavailable`,
`redis.unavailable`, `heartbeat.failed`, `call.adopted`, `recording.upload_failed`, `recording.delete_failed`,
`mail.failed`, `health.database`, and `unreportedCalls` staying above zero.
