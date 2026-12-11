#!/usr/bin/env bash
# Runs the production entry point (backend/src/platform/workers/index.ts) in workerd through `wrangler dev` with a local
# D1, and checks the HTTP contract plus both cron triggers. It needs no Cloudflare account and touches no remote resource
# (Wrangler may still check npm for an update).
#   npm run smoke:worker
#   SMOKE_PORT=18790 SMOKE_TIMEOUT=120 npm run smoke:worker
#   SMOKE_VERBOSE=1 npm run smoke:worker     # print the wrangler log even when the checks pass
# Uses backend/wrangler.dev.jsonc: the migrations are applied to a throw-away persistence directory that is removed on exit.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
port="${SMOKE_PORT:-18789}"
timeout="${SMOKE_TIMEOUT:-90}"
wrangler="$root/node_modules/.bin/wrangler"
config="$root/backend/wrangler.dev.jsonc"
origin="http://127.0.0.1:8080" # one of ALLOWED_ORIGINS in wrangler.dev.jsonc
base="http://127.0.0.1:$port"
work="$(mktemp -d)"
log="$work/wrangler.log"
wrangler_pid=""

export WRANGLER_SEND_METRICS=false
export WRANGLER_LOG_PATH="$work/wrangler-debug-logs"
export NO_COLOR=1

descendants() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null || true); do
    descendants "$child"
    echo "$child"
  done
}

cleanup() {
  status=$?
  trap - EXIT
  if [ -n "$wrangler_pid" ]; then
    # wrangler starts workerd as a child process: stop the whole tree, then force whatever is left.
    pids="$(descendants "$wrangler_pid") $wrangler_pid"
    kill $pids 2>/dev/null || true
    for _ in 1 2 3 4 5; do
      kill -0 "$wrangler_pid" 2>/dev/null || break
      sleep 1
    done
    kill -9 $pids 2>/dev/null || true
    { wait "$wrangler_pid"; } 2>/dev/null || true
  fi
  if { [ "$status" -ne 0 ] || [ -n "${SMOKE_VERBOSE:-}" ]; } && [ -f "$log" ]; then
    echo "--- wrangler log ---" >&2
    cat "$log" >&2
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

[ -x "$wrangler" ] || { echo "$wrangler is missing; run npm ci first." >&2; exit 2; }
# wrangler.dev.jsonc serves ../dist as the assets directory and refuses to start when it does not exist.
mkdir -p "$root/dist"

cd "$root/backend"
"$wrangler" d1 migrations apply DB --local --persist-to "$work/state" --config "$config" >"$work/migrations.log" 2>&1 || {
  cat "$work/migrations.log" >&2
  echo "applying the D1 migrations to the local database failed" >&2
  exit 1
}

"$wrangler" dev --local --test-scheduled --ip 127.0.0.1 --port "$port" --persist-to "$work/state" --config "$config" >"$log" 2>&1 &
wrangler_pid=$!

ready=""
for ((waited = 0; waited < timeout; waited++)); do
  if curl --silent --output /dev/null --max-time 2 "$base/agenda"; then ready=1; break; fi
  kill -0 "$wrangler_pid" 2>/dev/null || { echo "wrangler dev exited before it was ready" >&2; exit 1; }
  sleep 1
done
[ -n "$ready" ] || { echo "timed out after ${timeout}s waiting for wrangler dev to answer on $base" >&2; exit 1; }

failures=0
expect() {
  local want="$1" label="$2" got
  shift 2
  got="$(curl --silent --output /dev/null --max-time 20 --write-out '%{http_code}' "$@" || true)"
  if [ "$got" = "$want" ]; then
    printf 'ok   %-62s -> %s\n' "$label" "$got"
  else
    printf 'FAIL %-62s -> %s (expected %s)\n' "$label" "$got" "$want" >&2
    failures=$((failures + 1))
  fi
}

expect 200 "GET /agenda" "$base/agenda"
expect 401 "POST /propose (allowed Origin, no session)" --request POST --header "Origin: $origin" \
  --header "Content-Type: application/json" --data '{}' "$base/propose"
expect 303 "GET /app" "$base/app"
expect 204 "OPTIONS /propose (allowed Origin, preflight)" --request OPTIONS --header "Origin: $origin" \
  --header "Access-Control-Request-Method: POST" "$base/propose"
expect 403 "POST /propose (foreign Origin)" --request POST --header "Origin: https://evil.example" \
  --header "Content-Type: application/json" --data '{}' "$base/propose"
# The old worker authenticated before it looked for a route, so an unknown path is 401, not 404.
expect 401 "GET /does-not-exist (authenticates before not-found)" "$base/does-not-exist"
# --test-scheduled exposes the cron route below: https://developers.cloudflare.com/workers/configuration/cron-triggers/#test-cron-triggers-locally
# format=json returns the handler outcome, so a handler that throws fails here and not only in the log.
expect_scheduled() {
  local label="$1" cron="$2" body
  body="$(curl --silent --max-time 60 "$base/cdn-cgi/local/scheduled?format=json&cron=$cron" || true)"
  if [[ "$body" == *'"outcome":"ok"'* ]]; then
    printf 'ok   %-62s -> %s\n' "$label" "$body"
  else
    printf 'FAIL %-62s -> %s\n' "$label" "${body:-no response}" >&2
    failures=$((failures + 1))
  fi
}
expect_scheduled "scheduled * * * * * (minute drain)" '*+*+*+*+*'
expect_scheduled "scheduled 31 */3 * * * (cleanup)" '31+*/3+*+*+*'

sleep 1 # worker console output reaches the log asynchronously
if grep -n -i -E 'uncaught|\[ERROR\]|✘' "$log" >"$work/errors.txt"; then
  echo "FAIL wrangler log contains an uncaught exception or error:" >&2
  cat "$work/errors.txt" >&2
  failures=$((failures + 1))
else
  echo "ok   wrangler log has no uncaught exception"
fi

if [ "$failures" -ne 0 ]; then
  echo "$failures worker smoke check(s) failed" >&2
  exit 1
fi
echo "worker smoke checks passed"
