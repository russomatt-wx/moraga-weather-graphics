#!/bin/zsh
# Archive, export, and upload Diablo Labs to App Store Connect.
# Run this only after Matt's Apple Developer Program membership is approved.
# Do not commit the .p8 key, and do not invent Team ID / Key ID / Issuer ID.
#
# Required environment variables:
#   DEVELOPMENT_TEAM          10-character Apple Team ID
#   APP_STORE_CONNECT_KEY_ID  App Store Connect API Key ID
#   APP_STORE_CONNECT_ISSUER  App Store Connect Issuer ID
#   APP_STORE_CONNECT_KEY_PATH  Path to the downloaded AuthKey_XXXX.p8 file
#
# Optional:
#   UPLOAD=1                  Upload the exported IPA after a successful export
#   BUILD_NUMBER              Override CURRENT_PROJECT_VERSION (default: keep project value)

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT/App"
BUILD_DIR="$ROOT/build"
ARCHIVE_PATH="$BUILD_DIR/DiabloLabs.xcarchive"
EXPORT_DIR="$BUILD_DIR/export"
EXPORT_PLIST="$BUILD_DIR/ExportOptions.plist"

need() {
  if [[ -z "${(P)1:-}" ]]; then
    echo "Missing $1. See mobile/ios/SIGNING.md." >&2
    exit 1
  fi
}

need DEVELOPMENT_TEAM
need APP_STORE_CONNECT_KEY_ID
need APP_STORE_CONNECT_ISSUER
need APP_STORE_CONNECT_KEY_PATH

if [[ ! -f "$APP_STORE_CONNECT_KEY_PATH" ]]; then
  echo "API key file not found: $APP_STORE_CONNECT_KEY_PATH" >&2
  exit 1
fi

# altool looks for AuthKey_<KEYID>.p8 in a private_keys folder, not an arbitrary path.
KEY_DIR="${HOME}/.appstoreconnect/private_keys"
mkdir -p "$KEY_DIR"
cp "$APP_STORE_CONNECT_KEY_PATH" "$KEY_DIR/AuthKey_${APP_STORE_CONNECT_KEY_ID}.p8"
chmod 600 "$KEY_DIR/AuthKey_${APP_STORE_CONNECT_KEY_ID}.p8"

mkdir -p "$BUILD_DIR" "$EXPORT_DIR"
sed "s/TEAMID_PLACEHOLDER/${DEVELOPMENT_TEAM}/" "$ROOT/ExportOptions.plist" > "$EXPORT_PLIST"

VERSION_ARGS=()
if [[ -n "${BUILD_NUMBER:-}" ]]; then
  VERSION_ARGS+=(CURRENT_PROJECT_VERSION="$BUILD_NUMBER")
fi

echo "Archiving Diablo Labs…"
xcodebuild \
  -project "$APP_DIR/App.xcodeproj" \
  -scheme App \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$ARCHIVE_PATH" \
  -allowProvisioningUpdates \
  -authenticationKeyPath "$APP_STORE_CONNECT_KEY_PATH" \
  -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" \
  -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER" \
  -packageAuthorizationProvider netrc \
  DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM" \
  CODE_SIGN_STYLE=Automatic \
  "${VERSION_ARGS[@]}" \
  archive

echo "Exporting App Store IPA…"
xcodebuild \
  -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportPath "$EXPORT_DIR" \
  -exportOptionsPlist "$EXPORT_PLIST" \
  -allowProvisioningUpdates \
  -authenticationKeyPath "$APP_STORE_CONNECT_KEY_PATH" \
  -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" \
  -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER"

IPA="$(ls "$EXPORT_DIR"/*.ipa | head -n 1)"
echo "Exported $IPA"

if [[ "${UPLOAD:-0}" == "1" ]]; then
  echo "Uploading to App Store Connect…"
  xcrun altool --upload-app \
    --type ios \
    --file "$IPA" \
    --apiKey "$APP_STORE_CONNECT_KEY_ID" \
    --apiIssuer "$APP_STORE_CONNECT_ISSUER"
  echo "Upload submitted. Processing in App Store Connect usually takes several minutes."
else
  echo "Set UPLOAD=1 to send this IPA to App Store Connect."
fi
