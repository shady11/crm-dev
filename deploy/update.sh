#!/usr/bin/env bash
# Updates the CRM to the latest version of the checked-out branch, or to one
# commit of it (./deploy/update.sh <commit>). Takes a backup first, because new
# versions can change the database.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

# The build cache grows with every update and is only there for speed.
free_kb="$(df --output=avail -k / | tail -n 1)"
if [ "$free_kb" -lt $((5 * 1024 * 1024)) ]; then
  docker builder prune -af
fi

./deploy/backup.sh
git fetch --quiet origin
git merge --ff-only "${1:-@{upstream\}}"
./deploy/crm.sh up -d --build --wait --wait-timeout 300
docker image prune -f

# Read by auto-update.sh: this version is not only downloaded but running.
mkdir -p /var/lib/crm-update
git rev-parse HEAD > /var/lib/crm-update/installed
