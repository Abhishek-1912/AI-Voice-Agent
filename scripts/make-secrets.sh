#!/bin/sh
# Creates the files docker-compose reads. Existing files are kept. The folder is not in Git.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p secrets
chmod 700 secrets
random() { openssl rand -hex 32; }
[ -s secrets/postgres_password ] || random > secrets/postgres_password
[ -s secrets/database_url ] || printf 'postgresql://vaani:%s@db:5432/vaani\n' "$(cat secrets/postgres_password)" > secrets/database_url
[ -s secrets/redis_password ] || random > secrets/redis_password
[ -s secrets/redis_url ] || printf 'redis://:%s@redis:6379/0\n' "$(cat secrets/redis_password)" > secrets/redis_url
# The same Redis as seen by a voice service on the server's own network (docker-compose.linux.yml).
[ -s secrets/redis_url_local ] || printf 'redis://:%s@127.0.0.1:6379/0\n' "$(cat secrets/redis_password)" > secrets/redis_url_local
[ -s secrets/better_auth_secret ] || random > secrets/better_auth_secret
[ -s secrets/voice_service_secret ] || random > secrets/voice_service_secret
[ -f secrets/sarvam_api_key ] || : > secrets/sarvam_api_key
# The containers run as ordinary users, so the files must be readable; the folder keeps others out.
chmod 644 secrets/*
[ -s secrets/sarvam_api_key ] || echo "Now put your Sarvam key in secrets/sarvam_api_key"
