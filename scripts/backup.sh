#!/bin/sh
# Copies the database and Redis into BACKUP_DIR and removes copies older than BACKUP_KEEP_DAYS.
#
#   sh scripts/backup.sh [db|redis|all]
#
# Needs DATABASE_URL (or DATABASE_URL_FILE) and REDIS_URL. The copies hold customer data: keep them private.
set -eu
umask 077
[ -n "${PG_BIN:-}" ] && PATH="$PG_BIN:$PATH"
folder=${BACKUP_DIR:-backups}
what=${1:-all}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$folder"

# A copy gets its final name only when it is complete.
if [ "$what" = db ] || [ "$what" = all ]; then
  url=${DATABASE_URL:-$(cat "${DATABASE_URL_FILE:?set DATABASE_URL}")}
  pg_dump --format=custom --no-owner --file="$folder/db-$stamp.part" "$url"
  mv "$folder/db-$stamp.part" "$folder/db-$stamp.dump"
  echo "database copied to $folder/db-$stamp.dump"
fi
if [ "$what" = redis ] || [ "$what" = all ]; then
  redis-cli -u "${REDIS_URL:-redis://127.0.0.1:6379/0}" --rdb "$folder/redis-$stamp.part" >/dev/null
  mv "$folder/redis-$stamp.part" "$folder/redis-$stamp.rdb"
  echo "Redis copied to $folder/redis-$stamp.rdb"
fi
find "$folder" -type f \( -name 'db-*' -o -name 'redis-*' \) -mtime +"${BACKUP_KEEP_DAYS:-14}" -exec rm -f {} +
