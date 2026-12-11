#!/usr/bin/env bash
# Builds the Node backend image, runs it with a throw-away data volume and dummy, non-secret configuration,
# and checks the HTTP contract with smoke-http.sh. Requires a running Docker daemon.
#   scripts/smoke-docker.sh            # build, run, check, clean up
#   SMOKE_PORT=18787 SMOKE_TIMEOUT=60 scripts/smoke-docker.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
image="guildbase-api-smoke:$$"
container="guildbase-api-smoke-$$"
volume="guildbase-api-smoke-data-$$"
port="${SMOKE_PORT:-18787}"
timeout="${SMOKE_TIMEOUT:-30}"

docker info >/dev/null 2>&1 || { echo "The Docker daemon is not running." >&2; exit 2; }

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "--- container logs ---" >&2
    docker logs "$container" >&2 2>&1 || true
  fi
  docker rm --force "$container" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  docker rmi "$image" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

docker build --file "$root/backend/src/platform/node/Dockerfile" --tag "$image" "$root"

# A named volume is created with the image's /data ownership, so the non-root `node` user can write the database.
docker volume create "$volume" >/dev/null
docker run --detach --name "$container" \
  --publish "127.0.0.1:$port:8787" \
  --volume "$volume:/data" \
  --env ALLOWED_ORIGINS=http://127.0.0.1:8080 \
  --env ROSTER_URL=http://127.0.0.1:8080/data/site.json \
  --env CATALOG_URL=http://127.0.0.1:8080/data/dungeons.json \
  "$image" >/dev/null

ready=""
for ((waited = 0; waited < timeout; waited++)); do
  if curl --silent --fail --max-time 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1; then ready=1; break; fi
  if [ "$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null || echo false)" != "true" ]; then
    echo "the container exited before it became ready (exit code $(docker inspect --format '{{.State.ExitCode}}' "$container" 2>/dev/null || echo unknown)); its logs follow" >&2
    exit 1 # the cleanup trap prints the container logs
  fi
  sleep 1
done
[ -n "$ready" ] || { echo "timed out after ${timeout}s waiting for /healthz on port $port" >&2; exit 1; }

"$root/scripts/smoke-http.sh" "http://127.0.0.1:$port"
