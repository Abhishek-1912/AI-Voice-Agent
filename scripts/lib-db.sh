# Sourced by backup.sh and restore.sh. Every user of a computer can read the arguments of a running command, so
# passwords are taken out of the addresses and handed to the tools in their environment.

# "%40" and the like back into the characters they stand for.
unescape() {
  printf '%s' "$1" | LC_ALL=C awk 'BEGIN { for (i = 0; i < 256; i++) hex[sprintf("%02x", i)] = i }
    { out = ""
      while (match($0, /%[0-9A-Fa-f][0-9A-Fa-f]/)) {
        out = out substr($0, 1, RSTART - 1) sprintf("%c", hex[tolower(substr($0, RSTART + 1, 2))])
        $0 = substr($0, RSTART + 3)
      }
      printf "%s", out $0 }'
}

# split_address scheme://user:password@host/rest sets address_user, address_password and address (without either).
split_address() {
  scheme=${1%%://*}
  rest=${1#*://}
  authority=${rest%%/*}
  tail=${rest#"$authority"}
  address_user=
  address_password=
  case $authority in
    *@*)
      login=${authority%@*}
      authority=${authority##*@}
      case $login in
        *:*)
          address_user=${login%%:*}
          address_password=$(unescape "${login#*:}")
          ;;
        *) address_user=$login ;;
      esac
      ;;
  esac
  address="$scheme://$authority$tail"
}

# Prints the database address without its password, and exports the password for psql and pg_dump.
use_database() {
  # Read on a line of its own, so that a missing file stops the script.
  full_url=${DATABASE_URL:-}
  [ -n "$full_url" ] || full_url=$(cat "${DATABASE_URL_FILE:?set DATABASE_URL}")
  split_address "$full_url"
  [ -z "$address_password" ] || export PGPASSWORD="$address_password"
  database_url="$scheme://${address_user:+$address_user@}${address#*://}"
  # The password can also follow the question mark.
  case $database_url in
    *[?\&]password=*)
      query=${database_url#*\?}
      database_url=${database_url%%\?*}
      kept=
      old_ifs=$IFS
      IFS='&'
      set -f
      for part in $query; do
        case $part in
          password=*) PGPASSWORD=$(unescape "${part#password=}"); export PGPASSWORD ;;
          *) kept="${kept:+$kept&}$part" ;;
        esac
      done
      set +f
      IFS=$old_ifs
      database_url="$database_url${kept:+?$kept}"
      ;;
  esac
}
