#!/usr/bin/env bash
set -euo pipefail

# Uses a local simulator storefront in a separate test bundle, with no Docked web view.
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
if (( ${sdk%%.*} < 26 )); then
  echo "Xcode with iOS simulator SDK 26 or greater is required." >&2
  exit 1
fi
simulator=$(xcrun simctl list devices available --json | node -e '
  const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const supported = Object.entries(devices)
    .map(([runtime, devices]) => ({ version: Number(runtime.match(/\.iOS-(\d+)/)?.[1] || 0), devices }))
    .filter(r => r.version >= 26).sort((a, b) => b.version - a.version);
  const phone = supported.flatMap(r => r.devices).find(d => d.isAvailable && d.name.startsWith("iPhone"));
  if (!phone) throw Error("Install an iOS 26+ iPhone simulator runtime.");
  process.stdout.write(phone.udid);
')
result=$(mktemp -d "${TMPDIR:-/tmp}/docked-storekit-tests.XXXXXXXX")
xcodebuild -project ios/StoreKitAcceptance/StoreKitAcceptance.xcodeproj \
  -scheme StoreKitAcceptance -configuration Debug \
  -destination "platform=iOS Simulator,id=$simulator" \
  -parallel-testing-enabled NO -derivedDataPath "$result/DerivedData" \
  -resultBundlePath "$result/Acceptance.xcresult" CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- test
echo "Simulator StoreKit results: $result/Acceptance.xcresult"
