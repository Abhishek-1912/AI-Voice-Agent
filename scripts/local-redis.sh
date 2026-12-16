#!/bin/sh
# Starts the Redis used on your own computer, with a password. Docker has its own (docker-compose.yml).
#
#   sh scripts/local-redis.sh DATA_FOLDER PORT
#
# Prints the address, password included, for the voice service to use. Prints nothing when a Redis without a
# password is already running: it is not restarted, because calls may be using it.
set -eu
folder=$1
port=$2
mkdir -p "$folder"
chmod 700 "$folder"
[ -s "$folder/password" ] || (umask 077; LC_ALL=C tr -dc 'a-f0-9' </dev/urandom | head -c 48 >"$folder/password")
password=$(cat "$folder/password")

answer=$(redis-cli -p "$port" ping 2>&1 || true)
case $answer in
  PONG)
    echo "Redis on port $port runs without a password. Stop it (redis-cli -p $port shutdown) and start again." >&2
    exit 0
    ;;
  *NOAUTH*) ;;
  # The settings go in on standard input, so the password is not in the list of running programs.
  *) printf 'requirepass %s\n' "$password" | redis-server - --port "$port" --bind 127.0.0.1 --dir "$folder" --appendonly yes --save '' --daemonize yes >/dev/null ;;
esac
echo "redis://:$password@127.0.0.1:$port/0"
