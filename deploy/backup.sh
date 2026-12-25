#!/usr/bin/env bash
# Saves the database and the uploaded documents to one archive, keeps the last
# 14 days on this server, and uploads a copy when BACKUP_UPLOAD_URL is set.
set -euo pipefail
umask 077
cd "$(dirname "$(readlink -f "$0")")/.."

backup_dir="${BACKUP_DIR:-/var/backups/crm}"
name="crm-$(date -u +%Y%m%d-%H%M%S).tar.gz"
mkdir -p "$backup_dir"
work="$(mktemp -d "$backup_dir/.work.XXXXXX")"
trap 'rm -rf "$work"' EXIT

# shellcheck disable=SC2016 # expanded inside the container
./deploy/crm.sh exec -T db \
  sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$work/database.dump"
./deploy/crm.sh exec -T api \
  tar -C /var/lib/crm/uploads -cf - . > "$work/uploads.tar"

# Named only once complete, so a failed run never looks like a good backup.
tar -C "$work" -czf "$work/$name" database.dump uploads.tar
mv "$work/$name" "$backup_dir/$name"
find "$backup_dir" -maxdepth 1 -name 'crm-*.tar.gz' -mtime +14 -delete
echo "Saved $backup_dir/$name"

upload_url="$(sed -n 's/^BACKUP_UPLOAD_URL=//p' .env.prod)"
if [ -n "$upload_url" ]; then
  curl -fsS --retry 3 -T "$backup_dir/$name" "${upload_url%/}/$name"
  echo "Uploaded $name"
fi
