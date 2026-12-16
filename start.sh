#!/bin/sh
# Starts the local database, the voice service and the website. Then open http://localhost:3000
cd "$(dirname "$0")" || exit 1
export LC_ALL=en_US.UTF-8
PG=/opt/homebrew/opt/postgresql@16/bin
$PG/pg_ctl -D .pgdata status >/dev/null || $PG/pg_ctl -D .pgdata -o "-p 5434 -h 127.0.0.1 -k ''" -l .pgdata/server.log start || exit 1
redis_url=$(sh scripts/local-redis.sh .redisdata 6379) || exit 1
# Your own REDIS_URL, in the environment or backend/.env, is used instead.
if [ -n "$redis_url" ] && [ -z "${REDIS_URL:-}" ] && ! grep -qs '^REDIS_URL=.' backend/.env; then export REDIS_URL="$redis_url"; fi
curl -s -o /dev/null http://127.0.0.1:8766/ || backend/.venv/bin/python backend/live.py &
exec node frontend/node_modules/next/dist/bin/next dev frontend
