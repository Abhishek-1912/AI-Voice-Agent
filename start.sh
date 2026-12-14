#!/bin/sh
# Starts the local database, the voice service and the website. Then open http://localhost:3000
cd "$(dirname "$0")" || exit 1
export LC_ALL=en_US.UTF-8
mkdir -p .redisdata && chmod 700 .redisdata
PG=/opt/homebrew/opt/postgresql@16/bin
$PG/pg_ctl -D .pgdata status >/dev/null || $PG/pg_ctl -D .pgdata -o "-p 5434 -h 127.0.0.1 -k ''" -l .pgdata/server.log start || exit 1
redis-cli -p 6379 ping >/dev/null 2>&1 || redis-server --port 6379 --bind 127.0.0.1 --dir .redisdata --appendonly yes --save "" --daemonize yes
curl -s -o /dev/null http://127.0.0.1:8766/ || backend/.venv/bin/python backend/live.py &
exec node frontend/node_modules/next/dist/bin/next dev frontend
