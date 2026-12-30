#!/usr/bin/env bash
# Runs the dev server from the code in this checkout.
#   infra/dev/dev.sh up       build this checkout and start it
#   infra/dev/dev.sh <args>   any other docker compose command (ps, logs -f api, down)
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
export DEV_HOME="${DEV_HOME:-$HOME/.config/riftnet/dev}"
DEV_UID="$(id -u):$(id -g)"
export DEV_UID

[[ -f "$DEV_HOME/.env" ]] || {
  echo "Missing $DEV_HOME/.env. Copy infra/dev/.env.example there first." >&2
  exit 1
}

# The fixed name wins over COMPOSE_PROJECT_NAME, so this can never act on production.
compose() {
  docker compose --project-name riftnet-dev --env-file "$DEV_HOME/.env" \
    -f "$root/infra/prod/compose.yml" -f "$root/infra/dev/compose.yml" "$@"
}

if [[ "${1:-up}" == up ]]; then
  compose build
  compose up -d
  compose up -d --wait api web media
  echo "Running $(git -C "$root" describe --always --dirty) from $root"
else
  compose "$@"
fi
