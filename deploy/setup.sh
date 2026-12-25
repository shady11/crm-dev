#!/usr/bin/env bash
# Installs the CRM on a fresh Ubuntu server, with HTTPS and daily backups:
#
#   sudo ./deploy/setup.sh                     # free <ip>.sslip.io address
#   sudo ./deploy/setup.sh crm.example.kg      # your own domain
#
# Safe to run again: existing passwords and data are kept. Run it with another
# domain to move the CRM to that address.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

[ "$(id -u)" -eq 0 ] || { echo "Run this with sudo." >&2; exit 1; }

domain="${1:-}"

if ! command -v docker >/dev/null; then
  echo "Installing Docker..."
  installer="$(mktemp)"
  curl -fsSL https://get.docker.com -o "$installer"
  sh "$installer"
  rm -f "$installer"
fi

# Docker Hub refuses or drops connections from some networks (seen on Yandex
# Cloud). Google's public copy of the official images then takes over.
if [ ! -e /etc/docker/daemon.json ] && ! docker pull -q postgres:17-alpine; then
  echo "Docker Hub can't be reached, using mirror.gcr.io instead..."
  mkdir -p /etc/docker
  echo '{"registry-mirrors": ["https://mirror.gcr.io"]}' > /etc/docker/daemon.json
  systemctl restart docker
fi

set_env() { # key value
  if grep -q "^$1=" .env.prod; then
    sed -i "s|^$1=.*|$1=$2|" .env.prod
  else
    printf '%s=%s\n' "$1" "$2" >> .env.prod
  fi
}

if [ ! -f .env.prod ]; then
  if [ -z "$domain" ]; then
    ip="$(curl -fsS --retry 5 https://checkip.amazonaws.com)"
    domain="${ip//./-}.sslip.io"
  fi
  # Created unreadable to others before any secret goes in.
  install -m 600 .env.prod.example .env.prod
  set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  set_env JWT_SECRET "$(openssl rand -hex 32)"
fi

if [ -n "$domain" ]; then
  set_env CRM_DOMAIN "$domain"
  set_env FRONTEND_URL "https://$domain"
fi
domain="$(sed -n 's/^CRM_DOMAIN=//p' .env.prod)"

echo "Building and starting the CRM. The first build takes a while..."
./deploy/crm.sh up -d --build --wait --wait-timeout 300

cat > /etc/cron.d/crm-backup <<CRON
# Daily at 21:00 UTC (03:00 in Bishkek).
0 21 * * * root $PWD/deploy/backup.sh >> /var/log/crm-backup.log 2>&1
CRON

echo
echo "The CRM is running at https://$domain"
