#!/usr/bin/env bash
# Sets up the dev server on the VPS, or updates its files after infra/dev or
# infra/prod/compose.yml changed. Run as root from a copy of the infra folder:
#   infra/dev/install.sh
# Needs /opt/riftnet-dev/.env (see .env.example) and /opt/riftnet-dev/cloudflared.
set -euo pipefail

here=$(dirname -- "$(realpath -- "$0")")
target=/opt/riftnet-dev

[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
[[ -s "$target/.env" && -s "$target/cloudflared/config.yml" ]] ||
  { echo "Create $target/.env and $target/cloudflared first." >&2; exit 1; }

install -m 0644 "$here/../prod/compose.yml" "$target/prod.compose.yml"
install -m 0644 "$here/compose.yml" "$target/compose.yml"
install -m 0755 "$here/update.sh" "$target/update.sh.new"
mv -- "$target/update.sh.new" "$target/update.sh"
chmod 600 "$target/.env"
# The cloudflared image runs as this user.
chown -R 65532:65532 "$target/cloudflared"

# Each Scylla takes about 11000 of the default 65536. Without room, the next one
# to start fails, and that could be production's.
echo 'fs.aio-max-nr = 1048576' > /etc/sysctl.d/60-riftnet-aio.conf
sysctl -q -p /etc/sysctl.d/60-riftnet-aio.conf

cat > /etc/systemd/system/riftnet-dev-update.service <<UNIT
[Unit]
Description=Update the Riftnet dev server
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart=$target/update.sh
TimeoutStartSec=20min
Nice=10
UNIT
cat > /etc/systemd/system/riftnet-dev-update.timer <<UNIT
[Unit]
Description=Look for a new Riftnet dev version every minute

[Timer]
OnBootSec=2min
OnUnitInactiveSec=1min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload

# Apply changed settings to the version that already runs.
if [[ -s "$target/good" ]]; then "$target/update.sh" compose up --detach --wait; fi
systemctl enable --now riftnet-dev-update.timer
echo 'Done.'
