# Accounts and sessions

## How it works

Riftnet manages accounts directly in its own API using email and password, or a Google account. New accounts pick a unique username on first sign-in. Each login creates a per-device session that refreshes automatically in the background, and you can view or revoke other signed-in devices from settings.

What is supported today:

- **Registration and sign-in:** Email and password (8 to 128 characters, requiring uppercase, lowercase, a digit, and a symbol).
- **Google sign-in:** Choose **Continue with Google** in the web, desktop or Android app. If you already have an account with the same verified email, Google is linked to it. You can add a password later in **Settings → Account**. Self-hosted servers show the button only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.
- **Email verification:** Sends a 6-digit code over SMTP (or logs it in local dev if `SMTP_URL` is unset). You can resend codes from **Settings -> Account**. Signing in does not require verifying your email first.
- **Password change and reset:** Change your password while signed in (signs out other devices), or request a 6-digit reset code if you forgot it (signs out all devices).
- **Session management:** List active devices and sign out one device or all other devices at once.
- **Staying signed in:** Sign in again after reloading or closing a web tab, or opening another tab. Closing the page does not revoke the server session. Use **Log out** to end it. The installed desktop app remembers your login when secure storage is available. If you previously used browser storage, sign in once after updating.

Current limits:

- No GitHub sign-in yet.
- No 2FA (TOTP), passkeys, email change, or self-service account deletion yet.

For technical details on Argon2id hashing, Ed25519 access tokens, and refresh-token rotation, see [docs/architecture/identity-auth.md](../architecture/identity-auth.md).

## Verify registration and logout

Use a fresh test email and a local client connected to the real API.

1. On the login screen, choose **Create an account** and sign up with a fresh test email.
2. Pick a username and choose **Continue**. Confirm the app opens and shows your account in the sidebar.
3. Log out and confirm the app returns to the login screen.
4. Try signing in with the wrong password and confirm an error appears. Sign in with the correct password and confirm the app opens directly without asking for a username again.

## API smoke check

Run [scripts/smoke-auth.sh](../../scripts/smoke-auth.sh) against a local stack to verify registration, login, wrong-password handling, forged token rejection, user search, refresh token rotation, stolen-token reuse detection, and logout.
