#!/usr/bin/env bash
# One-time move off Zitadel: copies each account's bcrypt password hash (and
# its email, where the api never stored it) from the zitadel database into
# app.users. The api upgrades each hash to argon2id on that user's next login.
#
# Run after the api with migration 0014 is up, and before dropping the
# zitadel database. Dry run by default: it prints counts, then rolls back.
#
#   scripts/import-zitadel-passwords.sh discord2-prod-postgres-1          # dry run
#   scripts/import-zitadel-passwords.sh discord2-prod-postgres-1 --apply  # commit
#
# Safe to re-run: accounts that already have a password hash are skipped.
set -euo pipefail

pg=${1:?usage: $0 <postgres-container> [--apply]}
mode=${2:-}
[[ -z "$mode" || "$mode" == --apply ]] || { echo "unknown option: $mode" >&2; exit 2; }
finish=ROLLBACK
[[ "$mode" == --apply ]] && finish=COMMIT

psql() { docker exec -i "$pg" psql -U app -AtqX -v ON_ERROR_STOP=1 "$@"; }

# One UPDATE per Zitadel user, quoted by Postgres itself (format %L).
# Hashes never touch the terminal: they go straight from one psql to the other.
read -r -d '' export_sql <<'SQL' || true
WITH live AS (
  SELECT DISTINCT aggregate_id AS id FROM eventstore.events2
  WHERE aggregate_type = 'user' AND event_type IN ('user.human.added', 'user.human.registered')
  EXCEPT
  SELECT aggregate_id FROM eventstore.events2
  WHERE aggregate_type = 'user' AND event_type = 'user.removed'
), hashes AS (
  SELECT DISTINCT ON (aggregate_id) aggregate_id AS id, payload->>'encodedHash' AS hash
  FROM eventstore.events2
  WHERE aggregate_type = 'user' AND payload ? 'encodedHash'
  ORDER BY aggregate_id, position DESC, in_tx_order DESC
), emails AS (
  SELECT DISTINCT ON (aggregate_id) aggregate_id AS id, lower(payload->>'email') AS email
  FROM eventstore.events2
  WHERE aggregate_type = 'user' AND payload ? 'email'
    AND event_type IN ('user.human.added', 'user.human.registered', 'user.human.email.changed')
  ORDER BY aggregate_id, position DESC, in_tx_order DESC
)
SELECT format(
  'UPDATE users SET password_hash = %L, email = COALESCE(email, %L) '
  'WHERE legacy_identity_id = %L AND password_hash IS NULL;',
  h.hash, e.email, h.id)
FROM live JOIN hashes h USING (id) LEFT JOIN emails e USING (id);
SQL

report="SELECT format('users: %s, with password: %s, with email: %s, cannot log in: %s',
  count(*), count(password_hash), count(email),
  count(*) FILTER (WHERE password_hash IS NULL OR email IS NULL)) FROM users;"

{
  echo 'BEGIN;'
  psql -d zitadel -c "$export_sql"
  echo "$report"
  echo "$finish;"
} | psql -d app

if [[ "$finish" == ROLLBACK ]]; then
  echo "Dry run: nothing was saved. Re-run with --apply to commit."
else
  echo "Imported."
fi
