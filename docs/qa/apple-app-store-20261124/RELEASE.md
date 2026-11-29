# Docked for the Australian App Store

The release candidate starts at live web source `44e8f2d0249d0c79c26323928f0602183bb5ac98`. Google Play published the new descriptions, graphics and phone screenshots on 24 November. The iOS app is a separate submission. Apple sent the membership welcome and invoice, but an enabled App Store Connect team, app record, upload and App Review submission have yet to be verified.

## App Store Connect

1. Sign in as the enrolled Account Holder at [App Store Connect](https://appstoreconnect.apple.com/apps). Check the team, Business agreements and any outstanding paid-app tax or banking fields. Use the existing membership.
2. Inspect existing identifiers and app records before creating anything. Use the explicit bundle ID `au.com.docked.app` and Associated Domains. Register Docked for Australia and English (Australia). The prepared app version is 1.0. Select an unused build number. Use the [listing](listing.en-AU.json), [review notes](APP_REVIEW.md) and [privacy and rating worksheet](PRIVACY_AND_RATING.md) as drafts until checked against the archive and current feature flags.
3. Configure the four consumable products from the listing packet and read back their *actual* Australian storefront prices. The candidate requires A$7, A$19, A$49 and A$99 exactly. A missing price point or a different price needs a pricing decision. The Account Holder or authorised App Manager enters the reviewer contact and dedicated account in Apple's private fields.

## Build and verify

On an authorised Mac with Xcode 26 or later, use a clean checkout of this candidate and install its lockfile dependencies with `npm ci`. Build the simulator with `node scripts/prepare-ios.mjs` and `bash scripts/build-ios-simulator.sh`. Run `bash scripts/test-ios-storekit-simulator.sh`. These steps exercise the actual iOS project and the local StoreKit test storefront.

Provision the isolated review environment described in [SANDBOX.md](SANDBOX.md) and verify its first-party hostname `apple-review.docked.com.au`. Vercel returned 404 for both the alias and the Preview project domain during preparation. The archived app checks the deployment identity before it opens that host. TestFlight and App Review need access through the app with the dedicated review account.

Set `DOCKED_APPLE_TEAM_ID`, an unused `DOCKED_IOS_BUILD_NUMBER` and the verified `DOCKED_APPLE_REVIEW_DEPLOYMENT`. Supply the Vercel metadata read token to the preparation process through the signing environment, then run `bash scripts/archive-ios-app-store.sh` from the same checkout. The script drops the token before invoking Xcode, verifies the signed application identifier and Associated Domains entitlement, and prints the archive path. Validate and export for App Store Connect in Xcode Organizer. Check the distribution entitlement and provisioning profile on the exported app. Keep signing credentials in the authorised signing environment. Record the App Store Connect build ID when Apple finishes processing the upload.

The native environment determines which backend serves the app. Before enabling iOS 15 installation receipt routing, set `DOCKED_APPLE_APP_ID` from App Store Connect and verify `/api/store/apple/app-receipt` on the shipping host. Its independent `DOCKED_APPLE_APP_RECEIPT_ROUTING` switch has no purchase authority. Check a real zero-purchase install on a supported device. The endpoint uses Apple's production receipt service first and retries in Sandbox only on Apple's 21007 response. It returns the verified environment and bundle ID. iOS 16 and newer use StoreKit's signed AppTransaction. [Apple's receipt verification instructions](https://developer.apple.com/documentation/storekit/validating-receipts-with-the-app-store)

Run the [sandbox acceptance](SANDBOX.md) against a verified ordinary member and fictional inventory. Verify the four offers, interrupted checkout recovery, the actual wallet balance, pack opening and cards, refund processing, sign-in and email link return on the archived app. Record which checks used the simulator, TestFlight and a real iPhone. Use the [screenshot procedure](SCREENSHOTS.md) to capture the submitted iPhone and iPad UI. Supply accurate review notes covering the review account, Sandbox payment path, randomised pack odds, trading and any rewards actually available.

## Closed backend deployment

First verify the deployed source and migration history and authenticate a fresh encrypted database backup and isolated restore. Compare the current commercial receipts, wallet journals, card ownership, serials and recovery holds. Validate that pre-existing commercial receipts belong to Google and that the four Apple IDs are unused. Stop on an unexplained difference. Stage the same candidate used for the archive, with Apple selling closed.

Apply these migrations in order under the established deployment procedure:

1. `20261124150000_apple_commercial_receipts.sql` adds provider-scoped receipt binding and inserts four inactive Apple products.
2. `20261124150100_apple_notification_jobs.sql` adds the private notification queue.
3. `20261124150200_apple_commercial_reporting.sql` updates the Owner financial report for Apple and Google.

Read back the grants, policies, migration hashes, inactive Apple catalogue and protected-data comparisons. Exercise an authenticated Owner report and the existing Google read path. Keep the Apple association configuration empty until the signed application-identifier prefix has been read from the archive. Bind that prefix to `DOCKED_APPLE_APP_ID_PREFIX` and verify the public HTTPS association endpoint returns only the intended app and signup path.

Set the Apple numeric app ID, issuer, IAP key ID, IAP private key and distinct account-binding secret only in the corresponding restricted server environment. Configure App Store Server Notifications V2 to the verified HTTPS production receiver `/api/store/apple/notifications`. Before accepting customer money, record an authenticated provider test notification, durable queue entry, worker completion and real scheduled recovery. Use the separate [Sandbox configuration](SANDBOX.md) for review. Verify the privacy and refund URLs listed in App Store Connect on the actual host.

Submit the first iOS version with its four in-app purchases. Record Apple's review and availability statuses independently. Coordinate the Apple product switches, download availability and fulfilment with the approved Australian release. Monitor first customer receipts and notification processing.

## Recovery

To stop new sales, withdraw the Apple offers and close Apple checkout while retaining recovery and notifications for purchases already made. Preserve the provider-qualified receipt keys, signed-event history, customer credits and refund obligations. Keep the shared Google runtime and its existing checkout operational. Once Apple has created financial records, use forward fixes for schema or accounting issues and reconcile the affected transactions before reopening.
