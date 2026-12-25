#!/usr/bin/env bash
# Puts a backup made by backup.sh back, REPLACING the current database and
# uploaded documents:
#
#   sudo ./deploy/restore.sh /var/backups/crm/crm-20270101-210000.tar.gz
set -euo pipefail
umask 077
archive="$(readlink -f "${1:?Usage: restore.sh <backup.tar.gz>}")"
cd "$(dirname "$(readlink -f "$0")")/.."

if [ "${2:-}" != "--yes" ]; then
  read -rp "This replaces all current CRM data with $archive. Type yes: " answer
  [ "$answer" = "yes" ] || { echo "Cancelled."; exit 1; }
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
tar -C "$work" -xzf "$archive"
if [ ! -s "$work/database.dump" ] || [ ! -f "$work/uploads.tar" ]; then
  echo "Not a CRM backup." >&2
  exit 1
fi

./deploy/crm.sh up -d --wait db
./deploy/crm.sh stop api
# One transaction: if anything fails, the current data stays as it was.
# The schema is dropped whole, so tables newer than the backup go too.
{
  echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
  ./deploy/crm.sh exec -T db pg_restore --no-owner -f - < "$work/database.dump" \
    | sed '/^CREATE SCHEMA public;$/d'
} > "$work/restore.sql"
# shellcheck disable=SC2016 # expanded inside the container
./deploy/crm.sh exec -T db \
  sh -c 'psql -q -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  < "$work/restore.sql" > /dev/null
./deploy/crm.sh run --rm -T --no-deps --entrypoint sh api \
  -c 'find /var/lib/crm/uploads -mindepth 1 -delete && tar -C /var/lib/crm/uploads -xf -' \
  < "$work/uploads.tar"
./deploy/crm.sh up -d --wait --wait-timeout 300

echo "Restored $archive"
