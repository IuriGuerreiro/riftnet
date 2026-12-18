# Identity and auth

## In plain terms

Riftnet manages accounts directly in its own API using email and password, with no outside identity service in the middle. You can also sign in with Google. When you sign in with a password, the server verifies your password using Argon2id and gives your device a short-lived access token (15 minutes) plus a 30-day refresh token that rotates on every use. If someone tries to reuse an old refresh token, the server detects theft and signs that device out automatically.

Email verification and password resets work with 6-digit codes sent over SMTP so they work cleanly on both web and desktop without needing browser deep links.

## Technical details

Code: `services/api/src/features/auth/`.

### Design summary

| Topic | Implementation today |
| --- | --- |
| Identity store | `services/api` + Postgres (`users`, `devices`, `refresh_tokens`, `email_codes`, `oauth_identities`) |
| Password hash | Argon2id (`argon2` crate default: 19 MiB, 2 passes, 1 lane); legacy bcrypt hashes upgrade on login |
| Login methods | Email + password, Google (2FA and passkeys are planned, not shipped) |
| Access token | Ed25519-signed JWT (`EdDSA`), 15 min TTL. Each HTTP request also checks that the device was not signed out |
| Refresh token | 32-byte opaque token, 30 day TTL, stored as SHA-256 hash, rotated on use |
| Username | Unique (`3` to `32` chars, `a-z 0-9 _ .`), chosen after first sign-up |
| Client token storage | Currently `localStorage` via Zustand (`client/src/stores/auth.ts`); OS keychain on desktop is planned. Android uses the Keystore (`mobile/src/api/session.ts`) |

### Auth flow

```mermaid
flowchart LR
    App["Web / Electron app"] -- "email + password (HTTPS)" --> API["services/api"]
    API -- "access + refresh tokens" --> App
    API --- PG[("Postgres: users, devices, refresh_tokens, email_codes")]
    App -- "Bearer access token" --> WS["WebSocket & HTTP routes"]
```

- **Register (`POST /auth/register`):** Validates password rules (8 to 128 chars with uppercase, lowercase, digit, and symbol), hashes with Argon2id on a blocking thread, creates the user, device, and refresh token, and queues a 6-digit email verification code.
- **Login (`POST /auth/login`):** Rate-limited per IP and per email. Verifies against a dummy hash when the email does not exist so unknown emails and wrong passwords return `401 invalid_credentials` in the same amount of time.
- **Password-check concurrency:** Argon2id hashing runs on Tokio blocking threads behind a semaphore (`AUTH_CONCURRENCY`, default `2`, range `1` to `1024`). Requests waiting more than 250 ms return HTTP `429` even when `RATE_LIMITS=off`. Metrics: `auth_request_duration_seconds`, `auth_identity_queue_seconds`, `auth_identity_overload_total`.
- **Refresh rotation (`POST /auth/refresh`):** Marks the old token used and issues a fresh pair. Reuse within 30 seconds (such as two tabs refreshing at once) returns `409 refresh_superseded`; later reuse is treated as token theft and revokes the entire device.
- **Logout and revocation (`POST /auth/logout`, `DELETE /auth/sessions/{id}`):** Sets `devices.revoked_at` and publishes to NATS `device.<device_id>.revoked`, closing all open WebSockets for that device immediately with code `4003`. HTTP requests with that device's access token get `401 session_revoked` from then on.

### HTTP endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | none | Create account and start session |
| `POST` | `/auth/login` | none | Sign in with email and password |
| `POST` | `/auth/refresh` | refresh token | Rotate access and refresh tokens |
| `POST` | `/auth/logout` | access token | Revoke current device |
| `POST` | `/auth/password` | access token | Change password (needs the current password if the account has one; signs out other devices) |
| `POST` | `/auth/password/forgot` | none | Always returns `204`; emails a 6-digit reset code if the account exists |
| `POST` | `/auth/password/reset` | none | `{email, code, new_password}` -> resets password, verifies email, signs out all devices |
| `GET` | `/auth/account` | access token | `{email, email_verified, has_password, providers}` |
| `POST` | `/auth/email/verify/send` | access token | Send a new 6-digit verification code (1/min, 5/hour) |
| `POST` | `/auth/email/verify` | access token | `{code}` -> marks email verified |
| `POST` | `/auth/email/change/send` | access token | `{email, current_password}` sends a code to the new address (5/hour per user, 3/15 minutes per address) |
| `POST` | `/auth/email/change` | access token | `{email, code}` replaces and verifies the email (10/minute per user) |
| `GET` | `/auth/sessions` | access token | List active devices (`current` marks this one) |
| `DELETE` | `/auth/sessions` | access token | Sign out all other devices |
| `DELETE` | `/auth/sessions/{id}` | access token | Sign out one device (`404` if not yours) |
| `GET` | `/auth/oauth/providers` | none | Enabled providers, e.g. `["google"]` |
| `POST` | `/auth/oauth/google/nonce` | none | Android: one-time nonce and the client ID |
| `POST` | `/auth/oauth/google/token` | none | Android: swap a Google ID token for a session |
| `GET` | `/auth/oauth/{provider}/start` | none | `?redirect_uri&code_challenge` -> 302 to the provider |
| `GET` | `/auth/oauth/{provider}/callback` | none | Provider returns here -> 302 to `redirect_uri?code=` (or `?error=`) |
| `POST` | `/auth/oauth/exchange` | none | `{code, code_verifier, device}` -> session |
| `GET` | `/me` | access token | Current user profile |
| `PUT` | `/me/username` | access token | Claim unique username |

Errors use `{ "code": "...", "message": "..." }`.

### Access token payload

```text
header:  { alg: EdDSA, kid: <key id> }
payload: { sub: user_id, did: device_id, iat, exp (+15 min), iss: "api" }
```

### Email verification, change and reset codes

- The API stores a SHA-256 hash of each six-digit code with the user ID and purpose in `email_codes`.
- Reset codes also bind to the sign-in address. Change codes bind to the requesting device, both addresses and the current password hash. Email changes invalidate outstanding codes. A password reset checks that the account still has the same address when it updates the password.
- Expire after **15 minutes** or **5 wrong attempts**.
- Sent asynchronously over SMTP (`lettre`). If `SMTP_URL` is unset, development logs the email body to stdout; production logs only that mail is disabled. In local dev, set `SMTP_URL=smtp://127.0.0.1:7108` and read messages in Mailpit at `http://localhost:7109`.

### Google login

1. The app makes a PKCE pair and opens `/auth/oauth/google/start` in the system browser.
2. The api redirects to Google with its own `state` and PKCE, then handles the callback: it swaps Google's code (client secret) and reads the account id and email.
3. The api redirects to `redirect_uri?code=<one-time login code>`. The app swaps it at `POST /auth/oauth/exchange` with its verifier.

- **redirect_uri:** `http://127.0.0.1:<port>/callback` for desktop (Electron main listens for one request, RFC 8252, `client/electron/oauth.mjs`), or `<origin>/auth/callback` for an http(s) origin in `CORS_ORIGINS`.
- **Android** uses the phone's own account picker instead of a browser (`mobile/modules/google-login`). The app gets a one-time nonce and the client ID from `POST /auth/oauth/google/nonce`, asks Android for an ID token, and sends it to `POST /auth/oauth/google/token`. The api checks Google's signature, issuer, audience, expiry and the nonce, which works once. Accounts then follow the same rules as below.
- States live 10 min, login codes 2 min; both stored hashed, single use. A leaked login code is useless without the app's verifier.
- **Accounts:** a known `(provider, subject)` logs in. Otherwise Google's email must be verified. A new email creates an account (verified, no password). An existing email links only if our copy is verified too, else `account_exists`: this blocks someone who pre-registered a victim's email. It must also be a mailbox Google hosts (`@gmail.com` or a Workspace `hd` claim), else `use_password`: for other addresses Google may have checked the owner years ago.
- Accounts without a password can set one in Settings -> Account, or via forgot password.
- **Setup:** Google Cloud OAuth client (Web application), redirect URI `<API_PUBLIC_URL>/auth/oauth/google/callback` (prod: `https://api.riftnet.app/auth/oauth/google/callback`). Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; unset hides the button. No JavaScript origins needed. The Android picker also needs an **Android** OAuth client in the same Google Cloud project for each signing key: package `app.riftnet.mobile` plus the SHA-1 of the key (**Release app** prints it when it signs the APK; local builds use the standard Android debug key).
- GitHub login was dropped on purpose. Apple login is not planned for now.

### Security rules

- Never log passwords or tokens (verified by tests and `skip_all` on tracing spans).
- Wrong current password on `POST /auth/password` returns `400 wrong_password` (never `401`) so the client does not treat it as an expired session; 10 wrong attempts in 15 min return `429`.
- Login rate limits: 10/min per IP, 5/min per IP + email, and 20 failed attempts per 15 min per email. Register: 5/min per IP.
- "Per IP" means the visitor's address. Behind a proxy, `CLIENT_IP_HEADER` names the header that carries it; the production image uses Cloudflare's `cf-connecting-ip`. Set it only when the proxy always overwrites that header. An IPv6 `/64` network counts as one address.
- Signing key is auto-generated at `infra/.secrets/api_signing_key` outside production only.

### Historical Zitadel migration

Until December 2026, Zitadel managed accounts. Migration `0014_local_passwords` moved credentials into Postgres, and `scripts/import-zitadel-passwords.sh` imports legacy bcrypt hashes from Zitadel's event store. On next login, `services/api` verifies the bcrypt hash and transparently upgrades it to Argon2id.

### Planned (not shipped)

- Linking or unlinking Google from Settings while logged in.
- 2FA (TOTP) and passkeys.
- Email address change and self-service account deletion.
- OS keychain token storage on desktop.
- Hub-to-node signed tokens when independent community nodes launch.

### Testing

- Unit tests: `cargo test -p api`
- End-to-end smoke: `scripts/smoke-auth.sh`
