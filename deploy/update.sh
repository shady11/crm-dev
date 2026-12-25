#!/usr/bin/env bash
# Updates the CRM to the latest version of the checked-out branch. Takes a
# backup first, because new versions can change the database.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

./deploy/backup.sh
git pull --ff-only
./deploy/crm.sh up -d --build --wait --wait-timeout 300
docker image prune -f
