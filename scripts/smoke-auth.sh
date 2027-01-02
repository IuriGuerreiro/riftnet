#!/usr/bin/env bash
# End-to-end auth check against a running api + docker stack.
# Usage: scripts/smoke-auth.sh [api_url]
# Set MAILPIT_URL (e.g. http://127.0.0.1:7109) to also check email codes; the api
# must then send through that Mailpit (SMTP_URL=smtp://127.0.0.1:7108).
set -euo pipefail
API=${1:-http://127.0.0.1:7100}
EMAIL="smoke$(date +%s%N)@example.com"
PASS='Sm0ke-Test-Pass!'
DEV='{"name":"smoke test","platform":"desktop"}'
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
BODY=$TMP/body.json
fail() { echo "❌ $*"; exit 1; }
ok() { echo "✅ $*"; }
post() { curl -s -o "$BODY" -w '%{http_code}' -X "${3:-POST}" "$API$1" -H 'Content-Type: application/json' ${AUTH:+-H "Authorization: Bearer $AUTH"} ${2:+-d "$2"}; }
field() { python3 -c "import sys,json;print(json.load(open(sys.argv[1]))$1)" "$BODY"; }

[ "$(post /auth/register "{\"email\":\"$EMAIL\",\"password\":\"short\",\"device\":$DEV}")" = 400 ] && ok "weak password rejected" || fail "weak password"
[ "$(post /auth/register "{\"email\":\"nope\",\"password\":\"$PASS\",\"device\":$DEV}")" = 400 ] && ok "bad email rejected" || fail "bad email"

[ "$(post /auth/register "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"device\":$DEV}")" = 200 ] || fail "register: $(cat "$BODY")"
[ "$(field "['user']['username']")" = None ] && ok "register → no username yet" || fail "username should be empty"
[ "$(post /auth/register "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"device\":$DEV}")" = 409 ] && ok "duplicate email → 409" || fail "dup email"

[ "$(post /auth/login "{\"email\":\"$EMAIL\",\"password\":\"wrong-password\",\"device\":$DEV}")" = 401 ] && ok "wrong password → 401" || fail "wrong pw"
[ "$(post /auth/login "{\"email\":\"ghost@example.com\",\"password\":\"$PASS\",\"device\":$DEV}")" = 401 ] && ok "unknown email → 401 (same as wrong password)" || fail "unknown email"
[ "$(post /auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"device\":$DEV}")" = 200 ] && ok "login" || fail "login: $(cat "$BODY")"
ACCESS=$(field "['access_token']"); REFRESH=$(field "['refresh_token']")

[ "$(post /me '' GET)" = 401 ] && ok "/me without token → 401" || fail "/me no token"
AUTH=garbage; [ "$(post /me '' GET)" = 401 ] && ok "/me with forged token → 401" || fail "forged token"
AUTH=$ACCESS; [ "$(post /me '' GET)" = 200 ] && ok "/me with token" || fail "/me"

NAME="smoke_$(date +%s%N | tail -c 9)"
[ "$(post /me/username "{\"username\":\"no spaces\"}" PUT)" = 400 ] && ok "invalid username → 400" || fail "invalid username"
[ "$(post /me/username "{\"username\":\"$NAME\"}" PUT)" = 200 ] && ok "username set" || fail "set username: $(cat "$BODY")"
[ "$(field "['username']")" = "$NAME" ] || fail "username not saved"

# Search: a second user whose name starts with ours.
ME_AUTH=$AUTH; unset AUTH
[ "$(post /auth/register "{\"email\":\"b$EMAIL\",\"password\":\"$PASS\",\"device\":$DEV}")" = 200 ] || fail "register 2: $(cat "$BODY")"
AUTH=$(field "['access_token']")
[ "$(post /me/username "{\"username\":\"${NAME}b\"}" PUT)" = 200 ] || fail "set username 2"
OTHER_ID=$(field "['id']")
AUTH=$ME_AUTH
[ "$(post "/users/search?q=$(echo "$NAME" | tr a-z A-Z)" '' GET)" = 200 ] || fail "search: $(cat "$BODY")"
python3 - "$BODY" "${NAME}b" "$OTHER_ID" <<'CHECK' || fail "search results: $(cat "$BODY")"
import json
import sys

with open(sys.argv[1]) as response:
    users = json.load(response)
assert isinstance(users, list) and len(users) == 1, users
user = users[0]
assert user["username"] == sys.argv[2], user
assert user["id"] == sys.argv[3], user
assert "email" not in user, user
CHECK
ok "search (uppercase prefix) → only the other user, not me, no email"
[ "$(post "/users/search?q=no%20spaces" '' GET)" = 400 ] && ok "bad search query → 400" || fail "bad query"
unset AUTH; [ "$(post "/users/search?q=a" '' GET)" = 401 ] && ok "search without token → 401" || fail "search no token"
AUTH=$ME_AUTH

unset AUTH
[ "$(post /auth/refresh "{\"refresh_token\":\"$REFRESH\"}")" = 200 ] && ok "refresh rotates tokens" || fail "refresh: $(cat "$BODY")"
NEW_REFRESH=$(field "['refresh_token']")
[ "$(post /auth/refresh "{\"refresh_token\":\"$REFRESH\"}")" = 409 ] && ok "old token reused right away (2 tabs) → 409, not revoked" || fail "grace window: $(cat "$BODY")"
[ "$(post /auth/refresh "{\"refresh_token\":\"$NEW_REFRESH\"}")" = 200 ] && ok "newer token still works" || fail "newer token broken"
if [ "${SLOW:-0}" = 1 ]; then
  echo "   waiting 31s for the grace window to pass…"; sleep 31
  [ "$(post /auth/refresh "{\"refresh_token\":\"$REFRESH\"}")" = 401 ] && ok "old token reused later (theft) → 401" || fail "reuse not detected"
  [ "$(post /auth/refresh "{\"refresh_token\":\"$NEW_REFRESH\"}")" = 401 ] && ok "theft revoked the device" || fail "device not revoked"
else
  echo "   (skip theft check; run with SLOW=1 to wait out the 30s grace window)"
fi

[ "$(post /auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"device\":$DEV}")" = 200 ] || fail "login 2"
AUTH=$(field "['access_token']"); R2=$(field "['refresh_token']")
[ "$(post /auth/logout '')" = 204 ] && ok "logout" || fail "logout"
unset AUTH
[ "$(post /auth/refresh "{\"refresh_token\":\"$R2\"}")" = 401 ] && ok "refresh after logout → 401" || fail "logout didn't revoke"

# Password change and sessions, on the second account so the login and
# register rate limits (5/min) stay clear.
unset AUTH
E3="b$EMAIL"; NEW_PASS="${PASS}2"
[ "$(post /auth/login "{\"email\":\"$E3\",\"password\":\"$PASS\",\"device\":$DEV}")" = 200 ] || fail "login A: $(cat "$BODY")"
A=$(field "['access_token']")
[ "$(post /auth/login "{\"email\":\"$E3\",\"password\":\"$PASS\",\"device\":$DEV}")" = 200 ] || fail "login B"
B_REFRESH=$(field "['refresh_token']")
AUTH=$A
[ "$(post /auth/sessions '' GET)" = 200 ] || fail "sessions: $(cat "$BODY")"
[ "$(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(len(d)>=2,sum(x['current'] for x in d))" "$BODY")" = "True 1" ] \
  && ok "sessions lists every device, one marked current" || fail "sessions: $(cat "$BODY")"
[ "$(post /auth/password "{\"current_password\":\"${PASS}x\",\"new_password\":\"$NEW_PASS\"}")" = 400 ] && [ "$(field "['code']")" = wrong_password ] \
  && ok "change password with wrong current → 400 (not 401)" || fail "wrong current: $(cat "$BODY")"
[ "$(post /auth/password "{\"current_password\":\"$PASS\",\"new_password\":\"weakweakweak\"}")" = 400 ] && ok "weak new password (no upper/digit/symbol) rejected" || fail "weak new password"
[ "$(post /auth/password "{\"current_password\":\"$PASS\",\"new_password\":\"$NEW_PASS\"}")" = 204 ] && ok "password changed" || fail "change password: $(cat "$BODY")"
[ "$(post /me '' GET)" = 200 ] && ok "this device stays logged in" || fail "current device lost"
unset AUTH
[ "$(post /auth/refresh "{\"refresh_token\":\"$B_REFRESH\"}")" = 401 ] && ok "other device logged out by password change" || fail "other device survived"
[ "$(post /auth/login "{\"email\":\"$E3\",\"password\":\"$PASS\",\"device\":$DEV}")" = 401 ] && ok "old password no longer works" || fail "old password works"
[ "$(post /auth/login "{\"email\":\"$E3\",\"password\":\"$NEW_PASS\",\"device\":$DEV}")" = 200 ] && ok "new password works" || fail "new password"
C_REFRESH=$(field "['refresh_token']")
AUTH=$A
post /auth/sessions '' GET >/dev/null
C_ID=$(python3 -c "import json,sys;print([x['id'] for x in json.load(open(sys.argv[1])) if not x['current']][0])" "$BODY")
[ "$(post "/auth/sessions/$C_ID" '' DELETE)" = 204 ] && ok "revoke one session" || fail "revoke session: $(cat "$BODY")"
[ "$(post "/auth/sessions/$C_ID" '' DELETE)" = 404 ] && ok "revoking it again → 404" || fail "double revoke"
unset AUTH
[ "$(post /auth/refresh "{\"refresh_token\":\"$C_REFRESH\"}")" = 401 ] && ok "revoked session can't refresh" || fail "revoked session refreshed"
AUTH=$A
[ "$(post /auth/sessions '' DELETE)" = 200 ] && ok "log out other sessions ($(field "['revoked']") revoked)" || fail "revoke others: $(cat "$BODY")"

unset AUTH
[ "$(post /auth/oauth/providers '' GET)" = 200 ] && ok "oauth providers listed: $(field "['providers']")" || fail "providers: $(cat "$BODY")"
[ "$(post "/auth/oauth/nope/start?redirect_uri=x&code_challenge=y" '' GET)" = 404 ] && ok "unknown oauth provider → 404" || fail "unknown provider"
[ "$(post "/auth/oauth/google/callback?state=bogus&code=x" '' GET)" = 400 ] && ok "oauth callback with unknown state → 400 page" || fail "bogus state"
[ "$(post /auth/oauth/exchange "{\"code\":\"bogus\",\"code_verifier\":\"x\",\"device\":$DEV}")" = 400 ] && ok "oauth exchange with unknown code → 400" || fail "bogus exchange"

if [ -n "${MAILPIT_URL:-}" ]; then
  # Newest code sent to $1 whose subject mentions $2 (verification|reset).
  code_for() {
    for _ in $(seq 1 20); do
      c=$(python3 - "$MAILPIT_URL" "$1" "$2" <<'PY'
import json, sys, urllib.parse, urllib.request
base, to, kind = sys.argv[1:]
q = urllib.parse.quote(f'to:"{to}" subject:"{kind}"')
d = json.load(urllib.request.urlopen(f"{base}/api/v1/search?query={q}"))
# Search matches substrings ("bx@" contains "x@"), so check the exact recipient.
m = [x for x in d.get("messages") or [] if any(t["Address"] == to for t in x["To"])]
print(m[0]["Subject"][:6] if m else "")
PY
)
      [ -n "$c" ] && { echo "$c"; return; }
      sleep 0.5
    done
  }
  AUTH=$ME_AUTH
  [ "$(post /auth/account '' GET)" = 200 ] && [ "$(field "['email_verified']")" = False ] && ok "new account is unverified" || fail "account: $(cat "$BODY")"
  CODE=$(code_for "$EMAIL" verification); [ -n "$CODE" ] && ok "verification code emailed on register" || fail "no verification email"
  WRONG=$(printf '%06d' $(( (10#$CODE + 1) % 1000000 )))
  [ "$(post /auth/email/verify "{\"code\":\"$WRONG\"}")" = 400 ] && ok "wrong code → 400" || fail "wrong code: $(cat "$BODY")"
  [ "$(post /auth/email/verify "{\"code\":\"$CODE\"}")" = 204 ] && ok "email verified" || fail "verify: $(cat "$BODY")"
  post /auth/account '' GET >/dev/null; [ "$(field "['email_verified']")" = True ] || fail "still unverified"
  [ "$(post /auth/email/verify/send '')" = 409 ] && ok "resend when verified → 409" || fail "resend: $(cat "$BODY")"

  unset AUTH
  [ "$(post /auth/password/forgot '{"email":"ghost@example.com"}')" = 204 ] && ok "forgot for unknown email → 204 (no leak)" || fail "forgot ghost"
  [ "$(post /auth/password/forgot "{\"email\":\"$EMAIL\"}")" = 204 ] || fail "forgot: $(cat "$BODY")"
  CODE=$(code_for "$EMAIL" reset); [ -n "$CODE" ] && ok "reset code emailed" || fail "no reset email"
  RESET_PASS="${PASS}3"
  [ "$(post /auth/password/reset "{\"email\":\"$EMAIL\",\"code\":\"000000x\",\"new_password\":\"$RESET_PASS\"}")" = 400 ] && ok "bad reset code → 400" || fail "bad reset code"
  [ "$(post /auth/password/reset "{\"email\":\"$EMAIL\",\"code\":\"$CODE\",\"new_password\":\"$RESET_PASS\"}")" = 204 ] && ok "password reset" || fail "reset: $(cat "$BODY")"
  [ "$(post /auth/password/reset "{\"email\":\"$EMAIL\",\"code\":\"$CODE\",\"new_password\":\"$RESET_PASS\"}")" = 400 ] && ok "reset code works only once" || fail "code reused"
  [ "$(post /auth/login "{\"email\":\"$EMAIL\",\"password\":\"$RESET_PASS\",\"device\":$DEV}")" = 200 ] && ok "login with the reset password" || fail "login after reset: $(cat "$BODY")"

  AUTH=$(field "['access_token']")
  NEW_EMAIL="new$EMAIL"
  [ "$(post /auth/email/change/send "{\"email\":\"$NEW_EMAIL\",\"current_password\":\"wrong\"}")" = 400 ] && ok "email change requires current password" || fail "email change password"
  [ "$(post /auth/email/change/send "{\"email\":\"$E3\",\"current_password\":\"$RESET_PASS\"}")" = 409 ] && ok "taken email rejected" || fail "taken address"
  [ "$(post /auth/email/change/send "{\"email\":\"$NEW_EMAIL\",\"current_password\":\"$RESET_PASS\"}")" = 204 ] || fail "request email change: $(cat "$BODY")"
  CODE=$(code_for "$NEW_EMAIL" change); [ -n "$CODE" ] || fail "no change email"
  post /auth/account '' GET >/dev/null; [ "$(field "['email']")" = "$EMAIL" ] || fail "email changed before verification"
  [ "$(post /auth/email/change "{\"email\":\"other$EMAIL\",\"code\":\"$CODE\"}")" = 400 ] && ok "code bound to new address" || fail "accepted different address"
  [ "$(post /auth/email/change "{\"email\":\"$NEW_EMAIL\",\"code\":\"$CODE\"}")" = 204 ] || fail "change email: $(cat "$BODY")"
  post /auth/account '' GET >/dev/null
  [ "$(field "['email']")" = "$NEW_EMAIL" ] && [ "$(field "['email_verified']")" = True ] && ok "new email verified" || fail "email not updated"
  [ "$(post /auth/email/change "{\"email\":\"$NEW_EMAIL\",\"code\":\"$CODE\"}")" = 400 ] && ok "change code works only once" || fail "email code reused"
else
  echo "   (skip email checks; set MAILPIT_URL to run them)"
fi

echo "✅ all auth checks passed"
