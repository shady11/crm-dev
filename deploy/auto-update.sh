#!/usr/bin/env bash
# Installs each new version of the checked-out branch by itself, a few minutes
# after a pull request is merged:
#
#   sudo ./deploy/auto-update.sh on     # check every 5 minutes
#   sudo ./deploy/auto-update.sh off
#
# The server asks GitHub, so GitHub needs no key to this server and no port is
# opened. A version is installed only once all its GitHub checks have passed.
# Works while the repository is public. Log: /var/log/crm-auto-update.log
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

cron=/etc/cron.d/crm-auto-update
state=/var/lib/crm-update
log=/var/log/crm-auto-update.log

[ "$(id -u)" -eq 0 ] || { echo "Run this with sudo." >&2; exit 1; }
mkdir -p "$state"

say() { # to the log, and to the cloud console's serial port page
  local line
  line="$(date -u '+%F %T') auto-update: $*"
  echo "$line" >> "$log"
  { echo "$line" > /dev/console; } 2> /dev/null || true
}

# passed, waiting, or the names of the checks that failed.
checks() { # commit
  local repo
  repo="$(git remote get-url origin | sed -E 's|^.*github\.com[:/]||; s|\.git$||')"
  curl -fsS --max-time 30 \
    "https://api.github.com/repos/$repo/commits/$1/check-runs?per_page=100" |
    python3 -c '
import json, sys
runs = json.load(sys.stdin)["check_runs"]
bad = [r["name"] for r in runs if r["status"] == "completed"
       and r["conclusion"] not in ("success", "neutral", "skipped")]
if bad:
    print("failed: " + ", ".join(bad))
elif not runs or any(r["status"] != "completed" for r in runs):
    print("waiting")
else:
    print("passed")'
}

check() {
  # An update takes longer than the time between two checks.
  exec 9> "$state/lock"
  flock -n 9 || return 0

  local branch commit result tries
  branch="$(git rev-parse --abbrev-ref HEAD)"
  commit="$(git ls-remote origin "refs/heads/$branch" | cut -f 1)"
  [ -n "$commit" ] || return 0
  [ "$commit" != "$(cat "$state/installed" 2> /dev/null)" ] || return 0

  # Three tries for one version, then wait for the next one.
  tries="$(grep -c "^$commit$" "$state/failed" 2> /dev/null || true)"
  [ "${tries:-0}" -lt 3 ] || return 0

  result="$(checks "$commit")"
  if [ "$result" != passed ]; then
    # Once per version and result, not every 5 minutes.
    if [ "$commit $result" != "$(cat "$state/reported" 2> /dev/null)" ]; then
      say "${commit:0:7} not installed yet, checks $result"
      echo "$commit $result" > "$state/reported"
    fi
    return 0
  fi

  say "installing ${commit:0:7}"
  if ./deploy/update.sh "$commit" >> "$log" 2>&1 9>&-; then
    rm -f "$state/failed"
    say "installed ${commit:0:7}"
  else
    echo "$commit" >> "$state/failed"
    local end line
    end="$(tail -n 5 "$log")"
    say "installing ${commit:0:7} failed, see $log"
    while read -r line; do say "$line"; done <<< "$end"
  fi
}

case "${1:-}" in
  on)
    [ -e "$state/installed" ] || git rev-parse HEAD > "$state/installed"
    echo "*/5 * * * * root $PWD/deploy/auto-update.sh check >> $log 2>&1" > "$cron"
    say "on, now at $(git rev-parse --short HEAD)"
    ;;
  off)
    rm -f "$cron"
    say "off"
    ;;
  check) check ;;
  *)
    echo "Usage: $0 on|off" >&2
    exit 1
    ;;
esac
