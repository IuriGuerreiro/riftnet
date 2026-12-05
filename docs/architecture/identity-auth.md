# Identity and auth

## Overview

- **Our `api`** stores accounts and checks passwords itself. There is no identity provider.
- Passwords are hashed with **argon2id** in Postgres (`users.password_hash`).
- The api issues **our own tokens**. Everything else (WebSocket, media, nodes) only trusts our tokens.

```mermaid
flowchart LR
    App["📱 App<br/>(our login screens)"] -- "email + password<br/>(HTTPS)" --> API["🦀 api"]
    API -- "our tokens" --> App
    API --- PG[("🐘 Postgres<br/>users · password hashes · devices · refresh tokens")]
    App -- "access token" --> WS["WebSocket, media, nodes"]
```

Until 2026-12 Zitadel held accounts. See [Leaving Zitadel](#leaving-zitadel).

## Decided

| Topic         | Decision                                                                  |
| ------------- | ------------------------------------------------------------------------- |
| Provider      | None. The api hashes and checks passwords                                 |
| Password hash | argon2id, 19 MiB, 2 passes, 1 lane (OWASP minimum, `argon2` crate default) |
| Login UI      | **Native screens in our app** (no browser redirect)                       |
| Day-1 methods | Email + password. Google/GitHub later (needs browser + deep link)         |
| Access token  | Ours, Ed25519-signed, **15 min**, verified without a DB lookup            |
| Refresh token | Ours, opaque, **30 days**, one per device, stored hashed, rotated on use  |
| Username      | Picked **after first login**, unique                                      |
| Token storage | Desktop: OS keychain. Web: memory + refresh token in an `HttpOnly` cookie |

## Register

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API as api
    participant DB as Postgres
    App->>API: POST /auth/register {email, password, device}
    API->>API: validate (password 8–128 chars) + rate limit
    API->>API: argon2id hash (blocking thread)
    API->>DB: insert user (email, hash, no username yet)
    alt email taken (unique index)
        API-->>App: 409 email_taken
    else ok
        API->>DB: insert device + refresh token hash
        API-->>App: access token + refresh token
    end
    Note over App: username is empty → "Pick your username" screen
```

## Login

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API as api
    participant DB as Postgres
    App->>API: POST /auth/login {email, password, device}
    API->>API: rate limit (per IP + per email)
    API->>DB: find user id + password hash by email
    API->>API: verify hash (a dummy hash when the email is unknown)
    alt wrong password or unknown email
        API-->>App: 401 invalid_credentials (same answer, same time)
    else ok
        API->>DB: create device, store refresh token hash
        API-->>App: access token (15 min) + refresh token (30 days)
    end
```

### Password-check capacity

Hashing is CPU-heavy (~20–50 ms and 19 MiB each), so it runs on Tokio's
blocking threads, never on the async workers that serve chat.

`AUTH_CONCURRENCY` defaults to 2 per API process and accepts 1–1024. Login and
registration share this limit. Waiting longer than 250 ms returns HTTP 429. The
limit stays on when `RATE_LIMITS=off`. Match it to the CPU cores you can spare.

Metrics on `/metrics`: `auth_request_duration_seconds`,
`auth_identity_queue_seconds` and `auth_identity_overload_total`. The span
names are `password hash` and `password verify`.

Email is the login identifier. There is no email-change flow yet.

## Pick username (first login)

```mermaid
sequenceDiagram
    participant App
    participant API as api
    participant DB as Postgres
    App->>API: PUT /me/username {username} (Bearer access token)
    API->>API: Zod-equivalent check: 3–32 chars, a–z 0–9 _ .
    API->>DB: UPDATE users SET username (unique index)
    alt taken
        API-->>App: 409 username_taken
    else ok
        API-->>App: 200 {user}
    end
```

## Refresh (rotation + theft detection)

```mermaid
sequenceDiagram
    participant App
    participant API as api
    participant DB as Postgres
    App->>API: POST /auth/refresh {refresh token}
    API->>DB: look up hash
    alt valid and unused
        API->>DB: mark old as used, store new hash
        API-->>App: new access token + new refresh token
    else already used (stolen copy!)
        API->>DB: revoke the whole device
        API-->>App: 401 → log in again
    else expired / revoked
        API-->>App: 401 → log in again
    end
```

The app refreshes automatically shortly before the access token expires.

## Logout

`POST /auth/logout` revokes the current device and all its refresh tokens. HTTP access tokens still work until they expire (max 15 min).

Open sockets are closed right away:

1. Revoking a device (logout or refresh-token reuse) sets `devices.revoked_at`, then publishes an empty NATS message on `device.<device_id>.revoked`.
2. Every socket of that device listens on that subject and closes with **4003 `session_revoked`**.
3. The app clears its session and goes to `/login`.

The DB is the source of truth. If the NATS publish fails, the socket still closes when its token expires (**4002**). See [protocol.md](protocol.md#connecting).

## Endpoints (HTTP)

| Method | Path             | Auth          | Purpose                       |
| ------ | ---------------- | ------------- | ----------------------------- |
| POST   | `/auth/register` | —             | Create account + log in       |
| POST   | `/auth/login`    | —             | Email + password → our tokens |
| POST   | `/auth/refresh`  | refresh token | Rotate tokens                 |
| POST   | `/auth/logout`   | access token  | Revoke this device            |
| POST   | `/auth/password` | access token  | Change password (needs current); logs out other devices |
| GET    | `/auth/sessions` | access token  | Logged-in devices, `current` marks this one |
| DELETE | `/auth/sessions` | access token  | Log out every other device    |
| DELETE | `/auth/sessions/{id}` | access token | Log out one of your devices (404 if not yours) |
| GET    | `/auth/account` | access token | `{email, email_verified, has_password}` |
| POST   | `/auth/email/verify/send` | access token | Email a new verification code (1/min, 5/hour) |
| POST   | `/auth/email/verify` | access token | `{code}` → marks the email verified |
| POST   | `/auth/password/forgot` | — | `{email}` → always 204; emails a reset code if the account exists |
| POST   | `/auth/password/reset` | — | `{email, code, new_password}` → new password, all devices logged out |
| GET    | `/auth/oauth/providers` | — | Enabled providers, e.g. `["google","github"]` |
| GET    | `/auth/oauth/{provider}/start` | — | `?redirect_uri&code_challenge` → 302 to the provider |
| GET    | `/auth/oauth/{provider}/callback` | — | Provider returns here → 302 to `redirect_uri?code=` or `?error=` |
| POST   | `/auth/oauth/exchange` | — | `{code, code_verifier, device}` → our tokens |
| GET    | `/me`            | access token  | Current user                  |
| PUT    | `/me/username`   | access token  | Set username                  |

Errors use one shape: `{ "code": "username_taken", "message": "..." }`.

## Access token contents

```text
header:  { alg: EdDSA, kid: <key id> }
payload: { sub: user_id, did: device_id, iat, exp (+15 min), iss: "api" }
```

The `kid` lets us rotate signing keys: the api keeps old public keys until their tokens expire.

## Database

```mermaid
erDiagram
    users ||--o{ devices : has
    devices ||--o{ refresh_tokens : has
    users {
        bigint id PK "Snowflake"
        text email UK "lowercased login"
        text password_hash "argon2id PHC string"
        text legacy_identity_id "old Zitadel id, nullable"
        text username UK "nullable until picked"
        text display_name
        timestamptz created_at
    }
    devices {
        bigint id PK
        bigint user_id FK
        text name "e.g. G's PC"
        text platform "desktop | web"
        timestamptz last_seen_at
        timestamptz revoked_at
    }
    refresh_tokens {
        bigint id PK
        bigint device_id FK
        bytea token_hash UK "SHA-256"
        timestamptz expires_at
        timestamptz used_at
    }
```

## Email verification

- Register emails a **6-digit code**; Settings → Account can resend it. A verified email sets
  `users.email_verified_at`. Login does not require a verified email.
- Codes are stored as SHA-256 of `user id:purpose:code` in `email_codes`, one per user and
  purpose. They expire after **15 minutes** and die after **5 wrong tries**.
- Forgot password emails a reset code. The answer is always 204, so it can't tell who has
  an account. A reset logs out every device and also marks the email verified (the code
  proved ownership).
- Codes, not links: the desktop app has no deep links, and a code works on any device.
- Sending is SMTP (`lettre`), in the background so the request time doesn't leak anything.
  `SMTP_URL` unset: dev logs the email; production logs only that nothing was sent.

## Google and GitHub login

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant B as Browser
    participant API as api
    participant P as Google / GitHub
    App->>App: verifier + challenge (PKCE)
    App->>B: open /auth/oauth/{p}/start?redirect_uri&code_challenge
    B->>API: start
    API->>B: 302 to provider (our own state + PKCE)
    B->>P: user logs in
    P->>B: 302 to /auth/oauth/{p}/callback?code&state
    B->>API: callback
    API->>P: swap code (client secret) + read id and email
    API->>B: 302 to redirect_uri?code=<one-time login code>
    B->>App: desktop: 127.0.0.1 listener · web: /auth/callback page
    App->>API: POST /auth/oauth/exchange {code, verifier, device}
    API-->>App: access + refresh token
```

- **redirect_uri** must be `http://127.0.0.1:<port>/callback` (the desktop app listens there
  for one request, RFC 8252) or `<web origin>/auth/callback` for a `CORS_ORIGINS` http(s) origin.
- **PKCE twice:** the app's challenge guards the final swap, so a leaked login code is useless
  without the verifier. Our own verifier guards the provider swap.
- States live 10 min and login codes 2 min. Both are stored hashed and work once.
- **Accounts:** a known `(provider, subject)` logs in. Otherwise the provider's email must be
  verified. A new email creates an account (email already verified, no password). An existing
  email links only if **our** copy is verified too. Otherwise the answer is `account_exists`:
  this blocks someone who pre-registered a victim's email with a password.
- Accounts without a password can set one in Settings → Account (no current password asked),
  or through forgot password.
- Setup: create an OAuth app at Google Cloud / GitHub with callback
  `<API_PUBLIC_URL>/auth/oauth/<google|github>/callback`, then set `GOOGLE_CLIENT_ID`/`_SECRET`
  or `GITHUB_CLIENT_ID`/`_SECRET`. Unset = that button is hidden.
- Not yet: linking a provider from Settings while logged in, or unlinking one.

## Security rules

- **Never log passwords or tokens.** A test checks the logs.
- Same error for "unknown email" and "wrong password" (don't reveal who has an account).
- Password rules (api and app): 8–128 characters with upper case, lower case, a digit and a symbol.
- A wrong current password on `/auth/password` is `400 wrong_password`, never 401, so the app
  doesn't mistake it for an expired session. 10 wrong tries per 15 min per user, then 429.
- Rate limits: login 10/min per IP, 5/min per IP + email, and 100 **failed** attempts per 15 min per email
  (one IP can't reach that, so nobody can lock out a real user by spamming). Register 5/min per IP.
- Refresh token reuse within **30s** of rotation (two tabs, a retry) returns `409 refresh_superseded`;
  later reuse is treated as theft and revokes the device.
- Secret files (`infra/.secrets/`) are `0600`, folder `0700`. The signing key is only auto-created outside production.
- Refresh tokens are stored as SHA-256 hashes only.
- HTTPS everywhere outside local dev.

## Local setup

Nothing to set up for accounts: the api migrates Postgres on start.

Emails: set `SMTP_URL=smtp://127.0.0.1:7108` in `.env` and open Mailpit at
http://localhost:7109 to read them. Without it, the api logs each email.
Production: any SMTP provider, e.g. `SMTP_URL=smtps://resend:<api key>@smtp.resend.com:465`.

The api creates its token signing key at `infra/.secrets/api_signing_key` on first start.

To reset everything: `docker compose -f infra/docker-compose.yml down -v`, then `up -d --wait`.

## Leaving Zitadel

Migration `0014_local_passwords` adds `users.password_hash` and renames
`zitadel_id` to `legacy_identity_id`. Old accounts keep working:

1. Deploy the api. Until step 2, old accounts can't log in (new sign-ups work).
2. `scripts/import-zitadel-passwords.sh <postgres-container>` (dry run), then again
   with `--apply`. It copies each bcrypt hash and email from Zitadel's event store.
3. On the next successful login, the api checks the bcrypt hash and replaces it with argon2id.
4. Stop the old `zitadel` container. Keep its database until everyone has logged in once,
   then `DROP DATABASE zitadel`.

## Testing

- Unit tests: `cargo test -p api` (tokens, validation, rate limit).
- End to end: `scripts/smoke-auth.sh` against a running api + stack (register, login, wrong password,
  forged token, username, refresh rotation, stolen-token reuse, logout).

## Hub ↔ node trust (after the MVP)

1. A node generates an **Ed25519** key pair and registers with the hub.
2. The user logs in to the hub.
3. The hub issues a **signed token** for that node: `(user_id, node_id, exp)`.
4. The node verifies it with the **hub's public key**, offline, with no call to the hub.
5. The node never sees the password.

## Later

- 2FA (TOTP) and passkeys.
- Account deletion, email change, password reset.
- Revocation list for nodes.

## Risks

- Passwords pass through our api: logging mistakes would be serious (see the rules above).
- We own reset, verification, 2FA and OAuth. Each is a known pattern, but it is our code to get right.
- Password hashing costs api CPU. `AUTH_CONCURRENCY` caps it; watch the overload metric.
