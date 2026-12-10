#!/usr/bin/env bash
# HTTP smoke checks for a running GuildBase Node backend: smoke-http.sh BASE_URL
# Shared by smoke-docker.sh (the container image) and smoke-node.sh (the built bundle, laid out like the image).
set -euo pipefail

base="${1:?usage: smoke-http.sh BASE_URL}"
base="${base%/}"
failures=0

expect() {
  local want="$1" method="$2" path="$3" got
  got="$(curl --silent --output /dev/null --max-time 10 --write-out '%{http_code}' --request "$method" "$base$path" || true)"
  if [ "$got" = "$want" ]; then
    printf 'ok   %-4s %-10s -> %s\n' "$method" "$path" "$got"
  else
    printf 'FAIL %-4s %-10s -> %s (expected %s)\n' "$method" "$path" "$got" "$want" >&2
    failures=$((failures + 1))
  fi
}

expect 200 GET /healthz
expect 200 GET /agenda
expect 401 POST /propose
expect 303 GET /app

if [ "$failures" -ne 0 ]; then
  echo "$failures smoke check(s) failed" >&2
  exit 1
fi
echo "smoke checks passed"
