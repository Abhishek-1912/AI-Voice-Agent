# Backend

The voice service. `live.py` is the web server, `pipeline.py` the conversation, `lifecycle.py` what happens to a
call, `rules.py` what the AI may say, and `providers/` the speech and language suppliers.

Put the Sarvam key in `.env` in this folder. Never commit that file or share the key.
Set up once: `python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt`, then `.venv/bin/python live.py`

`devtools/voice_test.py` is a developer tool for trying prompts: `.venv/bin/python devtools/voice_test.py`, then
http://localhost:8765. It has no login; never put it on a server.

Deployment, settings, migrations and health checks: `../docs/DEPLOYMENT.md`.

## After pulling changes

    cd frontend && corepack pnpm install && LC_ALL=en_US.UTF-8 corepack pnpm db:setup

`db:setup` applies each pending file in `frontend/db/migrations/` once. Back up the database first.

## Email (verification and password reset)

Without email settings the links are written to `.mail-outbox/` in the folder the website was started from.
For real email, create a Resend account and put these in `frontend/.env.local`:

    RESEND_API_KEY=...
    MAIL_FROM=UpliftCalls <no-reply@your-domain>

## Limits

Defaults: 10 minutes a call; per business 2 calls at once, 60 minutes and 100 calls a day; everyone together
5 at once and 300 minutes a day. Change with `MAX_CALL_SECONDS`, `ORG_MAX_CONCURRENT`, `ORG_DAILY_MINUTES`,
`ORG_DAILY_CALLS`, `TOTAL_MAX_CONCURRENT`, `TOTAL_DAILY_MINUTES` in `frontend/.env.local`, or for one business
with the `max_concurrent` and `daily_minutes` columns of `workspaces`.

## Tests

    cd backend && .venv/bin/python -m unittest discover -s tests -t .
    cd frontend && corepack pnpm test && LC_ALL=en_US.UTF-8 corepack pnpm test:integration

The integration tests need the local database running and ports 3100 and 8799 free. They create and drop their
own databases and use a fake speech provider, so they cost nothing. `test:integration` rebuilds `.next`;
restart the development server afterwards.
