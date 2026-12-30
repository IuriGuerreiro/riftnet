#!/usr/bin/env bash
# Nightly backup of accounts, messages, files and the signing key into ./backups.
# Cron: 0 3 * * * /path/infra/prod/backup.sh
set -euo pipefail
umask 077
cd "$(dirname "$0")"
day=$(date +%F)
out="backups/$day.partial"
rm -rf -- "$out"
mkdir -p "$out"
c() { docker compose -f compose.yml --env-file .env exec -T "$@"; }

c postgres pg_dumpall -U app | gzip > "$out/postgres.sql.gz"

snap="backup-$day"
c scylla nodetool clearsnapshot -t "$snap" app > /dev/null
c scylla nodetool snapshot -t "$snap" app > /dev/null
c scylla cqlsh -e 'DESC KEYSPACE app' > "$out/scylla-schema.cql"
c scylla sh -c "cd /var/lib/scylla/data && tar -cf - app/*/snapshots/$snap" | gzip > "$out/scylla.tar.gz"
c scylla nodetool clearsnapshot -t "$snap" app > /dev/null

# The MinIO image has no tar.
docker run --rm -v discord2-prod_minio:/data:ro alpine:3.20 tar -C /data -cf - . | gzip > "$out/minio.tar.gz"
c api cat /secrets/api_signing_key > "$out/api_signing_key"

rm -rf -- "backups/$day"
mv -- "$out" "backups/$day"
find backups -mindepth 1 -maxdepth 1 -mtime +14 -exec rm -rf {} +
