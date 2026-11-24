# Capture Docked for the Australian App Store

Docked targets both iPhone and iPad. Capture its current on-device interface in English (Australia). Apple’s current specification names an iPhone with Dynamic Island (medium display) and a 13-inch iPad. The specification also lists accepted large iPhone sizes. Select the display wells offered by Docked’s actual App Store Connect record. [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)

The six November 24 Google Play gallery PNGs are 1080 × 1920 compositions from source `1a72ee7b3061959e75bfbc02908253f4fa87e6a7`. They establish the art direction, including the Legendary reveal, team field and Locker Room. They do not meet the listed iPhone and iPad dimensions. Capture the card face and field from the iOS candidate.

1. On a Mac with Xcode, prepare and build the iOS simulator application using `node scripts/prepare-ios.mjs` and `bash scripts/build-ios-simulator.sh`. Record the candidate commit. Boot the chosen simulator in Xcode, then run `xcrun simctl list devices booted` and `xcrun simctl install <UDID> "<path-to-App.app>"` using the build output.
2. Start the capture command from the repository root. It opens the installed Docked app. Sign in normally as a dedicated, authorised demonstration member. Open the actual collection, field or other intended screen. Use member-facing views with approved display data. Personal profiles, Owner figures, real member messages, notifications, contact details and proof-of-purchase information require exclusion. The pack catalogue and a saved private field can show the app without making a purchase, opening a new pack or sharing a message.
3. Inspect the full display. Once ready, type `CAPTURE` in the terminal. Pressing Return cancels. Each run writes one opaque JPEG to a new private directory in the Mac’s temporary folder, checks its original dimensions and prints the build number and SHA-256. Copy reviewed images into the private submission packet before temporary storage expires. The script has no submission step.

```sh
node scripts/capture-ios-store-screenshot.mjs <iphone-UDID> iphone-medium play-field
node scripts/capture-ios-store-screenshot.mjs <ipad-UDID> ipad-13 card-collection
```

Examples of supported simulator sizes are iPhone 17 Pro at 1206 × 2622 and 13-inch iPad Pro (M4) at 2064 × 2752. The script accepts corresponding landscape dimensions and the other original resolutions for those screen classes. For the separate large iPhone slot, use `iphone-large` on a compatible Pro Max simulator.
