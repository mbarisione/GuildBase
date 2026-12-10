#!/usr/bin/env bash
# Builds the Node backend image, runs it with a throw-away data volume and dummy, non-secret configuration,
# and checks the HTTP contract with smoke-http.sh. Requires a running Docker daemon.
#   scripts/smoke-docker.sh            # build, run, check, clean up
#   SMOKE_PORT=18787 scripts/smoke-docker.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
image="guildbase-api-smoke:$$"
container="guildbase-api-smoke-$$"
volume="guildbase-api-smoke-data-$$"
port="${SMOKE_PORT:-18787}"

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

for _ in $(seq 1 30); do
  if curl --silent --fail --max-time 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1; then break; fi
  sleep 1
done

"$root/scripts/smoke-http.sh" "http://127.0.0.1:$port"
