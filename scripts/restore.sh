#!/bin/sh
# Puts a copy made by backup.sh back, or checks that it can be.
#
#   sh scripts/restore.sh check FILE.dump          restores into a throwaway database, counts, removes it
#   sh scripts/restore.sh db FILE.dump --yes       REPLACES what is in DATABASE_URL
#   sh scripts/restore.sh redis FILE.rdb FOLDER    prepares an empty Redis data folder; start Redis on it after
set -eu
umask 077
[ -n "${PG_BIN:-}" ] && PATH="$PG_BIN:$PATH"
action=${1:?check, db or redis}
file=${2:?the backup file}
[ -f "$file" ] || { echo "no such file: $file" >&2; exit 1; }

database() { echo "${DATABASE_URL:-$(cat "${DATABASE_URL_FILE:?set DATABASE_URL}")}"; }
put_back() { pg_restore --no-owner --exit-on-error --single-transaction "$@" "$file"; }

case $action in
  check)
    url=$(database)
    server=${url%%\?*}
    name="vaani_restore_$$"
    psql "$url" -qc "create database $name"
    trap 'psql "$url" -qc "drop database $name"' EXIT
    copy="${server%/*}/$name"
    put_back --dbname="$copy"
    for table in user workspaces memberships leads calls call_events appointments usage_events jobs schema_migrations; do
      echo "$table $(psql "$copy" -Atc "select count(*) from \"$table\"")"
    done
    echo "the backup restores"
    ;;
  db)
    [ "${3:-}" = --yes ] || { echo "this replaces the database: add --yes" >&2; exit 1; }
    put_back --clean --if-exists --dbname="$(database)"
    echo "database restored"
    ;;
  redis)
    folder=${3:?the Redis data folder}
    mkdir -p "$folder"
    if [ -e "$folder/dump.rdb" ] || [ -e "$folder/appendonlydir" ]; then
      echo "$folder already has data: stop Redis and move it away first" >&2
      exit 1
    fi
    folder=$(cd "$folder" && pwd)
    cp "$file" "$folder/dump.rdb"
    # Redis keeps its data in an append-only file, so the copy is read once and written out in that form.
    sock=$(mktemp -d)
    redis-server --port 0 --unixsocket "$sock/r" --dir "$folder" --appendonly no --save "" --daemonize yes >/dev/null
    ask() { redis-cli -s "$sock/r" "$@"; }
    until [ "$(ask ping 2>/dev/null)" = PONG ]; do sleep 1; done
    ask config set appendonly yes >/dev/null
    until ask info persistence | grep -q '^aof_rewrite_in_progress:0' && ask info persistence | grep -q '^aof_rewrite_scheduled:0'; do sleep 1; done
    echo "restored $(ask dbsize) keys"
    ask shutdown nosave >/dev/null 2>&1 || true
    rm -rf "$sock"
    rm -f "$folder/dump.rdb"
    ;;
  *)
    echo "unknown action: $action" >&2
    exit 1
    ;;
esac
