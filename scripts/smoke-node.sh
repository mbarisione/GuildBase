#!/usr/bin/env bash
# Starts the built Node bundle the way the Dockerfile does and checks it with smoke-http.sh. No Docker needed.
# Run `npm run build` first. The bundle and the migrations are copied to a temporary directory with the same layout
# as the image (/app/main.js, /app/migrations), with the Dockerfile's environment and a throw-away data directory.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
port="${SMOKE_PORT:-18788}"
timeout="${SMOKE_TIMEOUT:-30}"
work="$(mktemp -d)"
server_pid=""

cleanup() {
  status=$?
  if [ -n "$server_pid" ]; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
  if [ "$status" -ne 0 ] && [ -f "$work/server.log" ]; then
    echo "--- server log ---" >&2
    cat "$work/server.log" >&2
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

[ -f "$root/backend/dist/node/main.js" ] || { echo "backend/dist/node/main.js is missing; run npm run build first." >&2; exit 2; }

mkdir -p "$work/app" "$work/data" "$work/assets"
cp "$root"/backend/dist/node/*.js "$work/app/"
cp -R "$root/backend/migrations" "$work/app/migrations"

(
  cd "$work/app"
  exec env -i PATH="$PATH" \
    NODE_ENV=production HOST=127.0.0.1 PORT="$port" \
    DATA_DIR="$work/data" ASSETS_DIR="$work/assets" MIGRATIONS_DIR="$work/app/migrations" \
    ALLOWED_ORIGINS=http://127.0.0.1:8080 \
    ROSTER_URL=http://127.0.0.1:8080/data/site.json \
    CATALOG_URL=http://127.0.0.1:8080/data/dungeons.json \
    node main.js
) >"$work/server.log" 2>&1 &
server_pid=$!

ready=""
for ((waited = 0; waited < timeout; waited++)); do
  if curl --silent --fail --max-time 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1; then ready=1; break; fi
  kill -0 "$server_pid" 2>/dev/null || { echo "the server exited early" >&2; exit 1; }
  sleep 1
done
[ -n "$ready" ] || { echo "timed out after ${timeout}s waiting for /healthz on port $port" >&2; exit 1; }

"$root/scripts/smoke-http.sh" "http://127.0.0.1:$port"
