# Backups, monitoring and recovery

## Backups

`scripts/backup.sh` copies the database and Redis; `scripts/restore.sh` puts them back. Docker Compose runs it
daily for the database and hourly for Redis, into the `backups` volume, and keeps `BACKUP_KEEP_DAYS` (14).

    sh scripts/backup.sh all                       # by hand: DATABASE_URL, REDIS_URL, BACKUP_DIR
    sh scripts/restore.sh check FILE.dump          # restores into a throwaway database and counts the rows

**Copy the backups off the server** (they hold customer data: encrypt them). A backup on the same disk does not
survive the disk. Recordings are not in these backups: they are in object storage (turn on its versioning only if
you also expire old versions), or in the `voice` volume, which needs its own copy.

Run `restore.sh check` every month.

## Restoring

Database (replaces everything in it):

    docker compose stop app voice monitor
    docker compose run --rm --entrypoint sh db-backup /scripts/restore.sh db /backups/db-....dump --yes
    docker compose start app voice monitor

Then delete again whatever was deleted after that backup was made.

Redis, only if its data is lost (it holds only calls in progress and unsent reports):

    docker compose stop voice redis
    docker compose run --rm --entrypoint sh -v vaani_redis:/data db-backup -c 'ls /data'   # must be empty
    docker compose run --rm --entrypoint sh -v vaani_redis:/data redis-backup /scripts/restore.sh redis /backups/redis-....rdb /data
    docker compose start redis voice

The volume name starts with the project's folder name; check it with `docker volume ls`.

Database passwords and the Redis password reach the backup tools through their environment, never as part of a
command.

## A voice service that is gone for good

Its calls are closed by another service on its own. Deleting one of those recordings keeps being asked until the
service is back. If it never will be, stop waiting for it, from a running voice service:

    docker compose exec voice python retire_worker.py WORKER_ID

(`WORKER_ID` is in the voice logs: look for `worker.away`.) It refuses while that service is running. Audio
that had not yet reached storage is only on the lost server's disk: **if the disk is destroyed, that audio is gone**,
and if the disk survives, wipe it.

## An enquiry link that leaked

Under Leads, an owner or admin can make a new link and either stop the old one at once or let it work for 24 more
hours while websites and Zapier are updated.

## When something breaks

| What happened | What recovers by itself | What you do |
|---|---|---|
| Voice service crashed or restarted | Unfinished calls are saved as failed with the minutes used; audio up to the last few seconds is kept and uploaded after half a minute | Nothing; check the logs for why |
| The server of one voice service is gone | Another service closes its calls within about 20 seconds | Bring it back, or copy its data folder to the new one: its recordings are there |
| Redis restarted | Everything, from its append-only file | Nothing |
| Redis data lost | Running services write their calls again | Restore the latest copy if a voice service was lost at the same time |
| Website down | Reports wait and are sent again; jobs wait in the database | Restart it |
| Jobs failed | Retried 8 times over about 20 minutes | Fix the cause, then `pnpm jobs:retry` |
| Speech provider refuses (no credit, outage) | Calls are saved as failed | Recharge or wait; the monitor alerts on failed calls |
| Storage down | Recordings stay on disk and are uploaded later; deletions are asked again | Fix storage |
| Database lost | Nothing | Restore the latest copy |

Limit: the last few seconds of a recording (up to about 5) are lost if the service dies, and the words of the
call since the last save likewise.

## Monitoring and alerts

The `monitor` service (`node scripts/monitor.mjs` in the website image) looks every minute at the website, the
database, the voice service, Redis, storage, the job queue, failed calls and the age of the newest database
backup. It speaks when something breaks, again every hour while broken, and once when it is solved. Messages hold
counts and fixed words only.

| Setting | Meaning |
|---|---|
| `ALERT_WEBHOOK_URL` | a Slack, Discord or Google Chat incoming webhook |
| `ALERT_EMAIL` | where to email (uses `RESEND_API_KEY`; without a verified domain only the account owner receives it) |
| `HEARTBEAT_URL` | opened every minute; point an outside service (Better Stack, Healthchecks.io) at it so that a dead server is noticed |
| `EXPECTED_WORKERS` | how many voice services should be running (1) |

`node scripts/monitor.mjs --once` prints what is wrong now. Until one of the first three settings is filled in,
alerts only go to the log. A monitor on the same server cannot report that the server is down: use the heartbeat.

## Checking that alerts arrive

Set `ALERT_EMAIL` (with `RESEND_API_KEY`) or `ALERT_WEBHOOK_URL`, then send a test message:

    docker compose run --rm monitor node scripts/monitor.mjs --test     # on the server
    pnpm monitor --test                                                  # locally, from frontend/

With `MAIL_FROM=onboarding@resend.dev`, Resend delivers only to the address that owns the Resend account.
