-- Passwords move from Zitadel into the api. See docs/architecture/identity-auth.md.
-- Existing accounts get their bcrypt hash from scripts/import-zitadel-passwords.sh.
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users RENAME COLUMN zitadel_id TO legacy_identity_id;
ALTER TABLE users ALTER COLUMN legacy_identity_id DROP NOT NULL;
