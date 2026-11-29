#!/usr/bin/env bash
set -euo pipefail

# Run on the team's signing Mac after npm ci. Xcode must already have
# permission to sign au.com.docked.app with its Associated Domains capability.
team=${DOCKED_APPLE_TEAM_ID:?Set the Apple Developer team ID shown in Membership details}
build=${DOCKED_IOS_BUILD_NUMBER:?Set the unused build number for App Store Connect}
[[ "$team" =~ ^[A-Z0-9]{10}$ && "$build" =~ ^[1-9][0-9]*$ ]] || {
  echo "Check the Apple team ID and numeric build number." >&2
  exit 1
}
sdk=$(xcrun --sdk iphoneos --show-sdk-version)
(( ${sdk%%.*} >= 26 )) || { echo "iOS 26 SDK or newer required." >&2; exit 1; }

review_deployment=${DOCKED_APPLE_REVIEW_DEPLOYMENT:?Set the verified isolated deployment serving apple-review.docked.com.au}
node scripts/prepare-ios.mjs --app-store-review "$review_deployment"
unset VERCEL_TOKEN
output=$(mktemp -d "${TMPDIR:-/tmp}/docked-app-store.XXXXXXXX")
archive="$output/Docked.xcarchive"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$output/DerivedData" \
  -archivePath "$archive" "DEVELOPMENT_TEAM=$team" "CURRENT_PROJECT_VERSION=$build" \
  DOCKED_STOREKIT_MODE=app-store archive

app="$archive/Products/Applications/App.app"
plist=/usr/libexec/PlistBuddy
test "$("$plist" -c 'Print CFBundleIdentifier' "$app/Info.plist")" = au.com.docked.app
test "$("$plist" -c 'Print CFBundleVersion' "$app/Info.plist")" = "$build"
test "$("$plist" -c 'Print DockedStoreKitMode' "$app/Info.plist")" = app-store
node --input-type=module - "$app" "$review_deployment" <<'JS'
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const app = process.argv[2];
const config = JSON.parse(readFileSync(join(app, "capacitor.config.json")));
assert.equal(config.server.url, "https://docked.com.au/app");
assert.equal(config.server.cleartext, false);
assert.equal(config.ios.appendUserAgent, "DockedIOS");
assert(!config.server.allowNavigation?.length && !config.plugins.DockedAppleBillingQA);
const reviewOrigin = "https://apple-review.docked.com.au";
assert.deepEqual(config.plugins.DockedAppleReleaseSandbox, { origin: reviewOrigin, deploymentId: process.argv[3] });
const sandboxOffline = readFileSync(join(app, "public/sandbox-offline.html"), "utf8");
assert(sandboxOffline.includes(reviewOrigin + "/app") && !sandboxOffline.includes("https://docked.com.au/app") && !sandboxOffline.includes(".vercel.app"));
assert(!existsSync(join(app, "public/preview-environment.json")));
for (const page of ["index.html", "offline.html"]) {
  const retry = readFileSync(join(app, "public", page), "utf8");
  assert(retry.includes("https://docked.com.au/app") && !retry.includes(".vercel.app"));
}
JS
codesign --verify --deep --strict "$app"
entitlements="$output/signed-entitlements.plist"
codesign --display --entitlements - --xml "$app" > "$entitlements"
test "$("$plist" -c 'Print com.apple.developer.team-identifier' "$entitlements")" = "$team"
app_id=$("$plist" -c 'Print application-identifier' "$entitlements")
[[ "$app_id" =~ ^[A-Z0-9]{10}\.au\.com\.docked\.app$ ]]
"$plist" -c 'Print com.apple.developer.associated-domains' "$entitlements" | grep -Eq '^[[:space:]]*applinks:docked\.com\.au[[:space:]]*$'
test -s "$app/PrivacyInfo.xcprivacy"
test -s "$app/public/offline.html"
echo "Archive ready for Xcode Organizer validation: $archive"
echo "Signed application identifier for universal links: $app_id"
