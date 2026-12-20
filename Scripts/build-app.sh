#!/bin/bash
# Bundles the extension and archives build/Bouncer.app, signed for distribution.
#
# Usage: Scripts/build-app.sh [version]
#   version   defaults to the latest git tag, or 0.0.0 when there is none
set -euo pipefail

source "$(dirname "$0")/vars.sh"

VERSION="${1:-$(git -C "$REPO_ROOT" describe --tags --abbrev=0 2>/dev/null | sed 's/^v//' || true)}"
VERSION="${VERSION:-0.0.0}"
ARCHIVE="${BUILD_DIR}/${APP_NAME}.xcarchive"
APP="${BUILD_DIR}/${APP_NAME}.app"

cd "$REPO_ROOT"

echo "==> Bundling the extension, version ${VERSION}"
BOUNCER_VERSION="$VERSION" pnpm build

echo "==> Archiving"
rm -rf "$ARCHIVE"
xcodebuild -quiet \
  -project "${APP_NAME}/${APP_NAME}.xcodeproj" \
  -scheme "$APP_NAME" \
  -configuration Release \
  -derivedDataPath "$BUILD_DIR" \
  -archivePath "$ARCHIVE" \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY="$SIGNING_IDENTITY" \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  OTHER_CODE_SIGN_FLAGS=--timestamp \
  MARKETING_VERSION="$VERSION" \
  archive

rm -rf "$APP"
ditto "${ARCHIVE}/Products/Applications/${APP_NAME}.app" "$APP"

echo "==> Removing the build copies from Launch Services"
unregister_copies \
  "$APP" \
  "${ARCHIVE}/Products/Applications/${APP_NAME}.app" \
  "${BUILD_DIR}/Build/Intermediates.noindex/ArchiveIntermediates/${APP_NAME}/InstallationBuildProductsLocation/Applications/${APP_NAME}.app"

echo "==> Verifying the signature"
codesign --verify --deep --strict "$APP"

echo
echo "==> ${APP}"
echo "    version ${VERSION}"
