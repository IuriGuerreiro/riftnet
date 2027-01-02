#!/usr/bin/env bash
# Runs on the VPS every minute (riftnet-dev-update.timer). Starts the newest
# images that the Dev server workflow published, and goes back to the last good
# ones if they fail. Installed in /opt/riftnet-dev by install.sh.
#   update.sh                 deploy if something new was published
#   update.sh compose <args>  any docker compose command (ps, logs api, down)
set -euo pipefail
umask 077
cd -- "$(dirname -- "$(realpath -- "$0")")"

registry=ghcr.io/iuriguerreiro/riftnet-dev

# The fixed name means this can never act on production.
compose() { # revision, args
  DEV_REVISION=$1 docker compose --project-name riftnet-dev --env-file .env \
    -f prod.compose.yml -f compose.yml "${@:2}"
}

# Web goes last: its /revision.txt tells the workflow that everything is up.
start() { # revision
  compose "$1" up --detach --wait --wait-timeout 240 api media mailpit &&
    compose "$1" up --detach --wait --wait-timeout 90 web cloudflared
}

good=$(cat good 2> /dev/null || true)

if [[ "${1:-}" == compose ]]; then
  compose "${good:-none}" "${@:2}"
  exit
fi

exec 9> lock
flock --nonblock 9 || exit 0

docker pull --quiet "$registry-web:dev" > /dev/null
new=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$registry-web:dev")
[[ "$new" =~ ^[a-f0-9]{40}$ ]] || { echo "ERROR: the web image has no revision." >&2; exit 1; }
[[ "$new" != "$good" && "$new" != "$(cat failed 2> /dev/null || true)" ]] || exit 0

echo "Deploying $new"
for name in api media web; do docker pull --quiet "$registry-$name:$new" > /dev/null; done

if ! start "$new"; then
  compose "$new" logs --tail 20 api media 2>&1 | cut -c1-300 | sed -E 's#://[^@ ]+@#://***@#g' || true
  echo "$new" > failed
  [[ -z "$good" ]] || start "$good" || echo "ERROR: $good doesn't start either." >&2
  echo "FAILED: $new. Running: ${good:-nothing}. Database changes were not undone." >&2
  exit 1
fi
echo "$new" > good
rm -f failed
echo "OK: $new"

# Keep only the images in use and the version before them.
docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$registry-" |
  grep -vE ":(dev|$new|${good:-none})$" | xargs -r docker image rm > /dev/null 2>&1 || true
