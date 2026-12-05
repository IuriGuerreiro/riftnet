-- Google / GitHub login. See docs/architecture/identity-auth.md.
CREATE TABLE oauth_identities (
    provider    TEXT NOT NULL,
    subject     TEXT NOT NULL,                     -- the provider's stable user id
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, subject)
);
CREATE INDEX oauth_identities_user_id_idx ON oauth_identities (user_id);

-- Between /start and the provider's callback. Single use, 10 minutes.
CREATE TABLE oauth_states (
    state_hash         BYTEA PRIMARY KEY,           -- SHA-256 of the state parameter
    provider           TEXT NOT NULL,
    redirect_uri       TEXT NOT NULL,
    app_challenge      TEXT NOT NULL,               -- the app's PKCE S256 challenge
    provider_verifier  TEXT NOT NULL,               -- our PKCE verifier toward the provider
    expires_at         TIMESTAMPTZ NOT NULL
);

-- Handed to the app's redirect; swapped for a session at /auth/oauth/exchange. 2 minutes.
CREATE TABLE oauth_login_codes (
    code_hash      BYTEA PRIMARY KEY,
    user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    app_challenge  TEXT NOT NULL,
    expires_at     TIMESTAMPTZ NOT NULL
);
