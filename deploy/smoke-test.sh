#!/usr/bin/env bash
# CI only (.github/workflows/deploy.yml): checks a CRM freshly installed by
# setup.sh at "localhost". It creates accounts and restores a backup, so never
# run it on a server with real data.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
grep -qx 'CRM_DOMAIN=localhost' .env.prod || { echo "Test installs only." >&2; exit 1; }

url="https://localhost:${HTTPS_PORT:-443}"
password=Smoke-test-1
crm() { ./deploy/crm.sh "$@"; }
get() { curl -fsSk --retry 10 --retry-all-errors --retry-delay 2 "$@"; }
login() { # email -> HTTP status
  curl -sk -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$password\"}" "$url/api/auth/login"
}
provision() { # email
  crm exec -T -e ADMIN_PASSWORD="$password" api \
    npm run provision:super-admin -- --email "$1" --name Smoke
}
expect() { # what expected actual
  [ "$2" = "$3" ] || { echo "FAIL $1: expected $2, got $3" >&2; exit 1; }
  echo "ok   $1"
}

grep -q '"database":"ok"' <<< "$(get "$url/api/health")"
echo "ok   API over HTTPS"
grep -q '<div id="root"' <<< "$(get "$url/deals")"
echo "ok   web app"
expect "socket.io" 0 "$(get "$url/socket.io/?EIO=4&transport=polling" | cut -c1)"

provision before@example.com
expect "sign-in" 201 "$(login before@example.com)"

crm exec -T api node -e '
  require("playwright").chromium.launch().then(async (b) => {
    const p = await b.newPage();
    await p.setContent("<h1>Договор</h1>");
    const pdf = await p.pdf();
    await b.close();
    if (pdf.subarray(0, 4).toString() !== "%PDF") process.exit(1);
  }).catch((e) => { console.error(e); process.exit(1); });'
echo "ok   PDF"

crm exec -T api sh -c 'echo original > /var/lib/crm/uploads/smoke.txt'
./deploy/backup.sh
backup="$(find /var/backups/crm -name 'crm-*.tar.gz' | sort | tail -1)"
provision after@example.com
crm exec -T api sh -c 'echo changed > /var/lib/crm/uploads/smoke.txt'
expect "second account" 201 "$(login after@example.com)"

./deploy/restore.sh "$backup" --yes
get "$url/api/health" > /dev/null
expect "restored account" 201 "$(login before@example.com)"
expect "later account gone" 401 "$(login after@example.com)"
expect "restored document" original \
  "$(crm exec -T api cat /var/lib/crm/uploads/smoke.txt)"

# Running setup again must keep the passwords and the data.
./deploy/setup.sh
expect "sign-in after a second setup" 201 "$(login before@example.com)"
