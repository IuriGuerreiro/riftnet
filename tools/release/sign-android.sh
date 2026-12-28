#!/usr/bin/env bash
# Usage: sign-android.sh <built.apk> <signed.apk> <expected version>
# Needs ANDROID_HOME, ANDROID_KEYSTORE (base64 PKCS12) and ANDROID_KEYSTORE_PASSWORD.
set -euo pipefail

in=$1 out=$2 version=$3
: "${ANDROID_HOME:?}" "${ANDROID_KEYSTORE:?}" "${ANDROID_KEYSTORE_PASSWORD:?}"
export ANDROID_KEYSTORE_PASSWORD

tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
keystore=$(mktemp)
trap 'rm -f "$keystore"' EXIT
base64 -d <<< "$ANDROID_KEYSTORE" > "$keystore"

badging=$("$tools/aapt2" dump badging "$in")
grep -q "^package: name='app.riftnet.mobile' .*versionName='$version'" <<< "$badging" \
  || { echo "$in is not Riftnet $version" >&2; exit 1; }
if grep -q "^application-debuggable" <<< "$badging"; then
  echo "$in is a debug build" >&2
  exit 1
fi

mkdir -p "$(dirname "$out")"
"$tools/apksigner" sign --ks "$keystore" --ks-type PKCS12 --ks-key-alias riftnet \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --v4-signing-enabled false --out "$out" "$in"

certs=$("$tools/apksigner" verify --print-certs "$out")
echo "$certs"
if grep -q "CN=Android Debug" <<< "$certs"; then
  echo "$out is signed with the debug key" >&2
  exit 1
fi
