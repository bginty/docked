#!/usr/bin/env bash
set -euo pipefail

# Run from the repository root after node scripts/prepare-ios.mjs.
# A temporary DerivedData directory keeps results isolated from previous builds.
sdk_version=$(xcrun --sdk iphonesimulator --show-sdk-version)
if (( ${sdk_version%%.*} < 26 )); then
  echo "An iOS 26 or newer simulator SDK is required (found $sdk_version)." >&2
  exit 1
fi
xcodebuild -version
derived=$(mktemp -d "${TMPDIR:-/tmp}/docked-ios-simulator.XXXXXXXX")
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$derived" \
  CODE_SIGNING_ALLOWED=NO build

product="$derived/Build/Products/Release-iphonesimulator/App.app"
bundle_id=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$product/Info.plist")
test "$bundle_id" = 'au.com.docked.app'
test -s "$product/App"
test -s "$product/Assets.car"
test -s "$product/PrivacyInfo.xcprivacy"
test -s "$product/capacitor.config.json"
test -s "$product/public/offline.html"
test ! -e "$product/public/preview-environment.json"
echo "Built simulator app $bundle_id with SDK $sdk_version at $product"
