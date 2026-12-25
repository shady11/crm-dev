#!/usr/bin/env bash
# docker compose for the CRM on this server, with the right files filled in:
#
#   sudo ./deploy/crm.sh ps
#   sudo ./deploy/crm.sh logs -f api
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

exec docker compose \
  --project-directory . \
  -f docker-compose.prod.yml \
  -f deploy/docker-compose.https.yml \
  --env-file .env.prod \
  "$@"
