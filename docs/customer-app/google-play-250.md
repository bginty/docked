# Proposed $250 and $500 Google Play credit packages

Both packages are one-time Australian consumables for `docked.fantasy`. Prices include GST. Each package provides one credit per AUD cent.

| Price (AUD) | Docked Credits | Google Play product ID | Prepared input |
| --- | ---: | --- | --- |
| $250.00 | 25,000 | `docked_credits_25000_v1` | [250 product](../../config/proposed-google-credit-product.json) |
| $500.00 | 50,000 | `docked_credits_50000_v1` | [500 product](../../config/proposed-google-credit-product-500.json) |

Each draft specifies the Australian `buy-au` purchase option, quantity one and zero bonus credits. Use the regular one-time buy option without offers, rental or pre-order. [Google Play one-time products](https://developer.android.com/google/play/billing/one-time-products)

## Current availability

Read-only checks on 6 December 2026 found four active Play products for $7, $19, $49 and $99 AUD. All four returned an available AU price under their active `buy-au` option. Both proposed product IDs returned HTTP 404. The production ledger listed four approved Google products and four approved Apple products. Each product's credit amount matched its AUD cents. Commercial Google sales used the four-product catalogue approval.

| Google catalogue | Isolated Android commercial candidate | Admission for the proposed packages |
| --- | --- | --- |
| Existing four | Default build | Both hidden |
| Four plus $250 | `-PdockedTest250CreditProduct=true` | Exact five-product approval and approved $250 product row required |
| Four plus $250 and $500 | `-PdockedTest500CreditProduct=true` | Exact six-product approval and an approved row for each proposed amount required |

Both checkout and first receipt fulfilment check the approved product ID, version, credits and AUD cents. The verifier independently reads Google's purchase and order. Each receipt is bound to one account. Recorded receipts remain reconcilable after retirement. Credits from these top-ups can be spent in the app and have no withdrawal value. Apple has its own product approval. Web-wallet checkout continues to point customers to the authorised stores.

## Evidence required for release

1. Confirm the proposed amounts fit the existing account and provider spending limits. Obtain commercial and pricing-disclosure approval. Purchases use the existing AU, regional, age, consent, phone, account-hold and rate controls.
2. Configure and verify each one-time product in Play Console. Test the isolated candidate with a license tester, a test payment method and an acceptance ledger on a device. Verify the localized prices, cancellation, pending and verified settlement, repeat receipt delivery, refund and reconciliation for both amounts.
3. After CRM compatibility and release approval, coordinate approved product rows, the matching catalogue approval, published pricing disclosures and a compatible Android build. Keep each offer unavailable until its checkout and receipt paths have passed the device tests.
4. To withdraw an offer, retire the relevant product and return to the exact five- or four-product catalogue as applicable. Preserve historical journals, lots and bound receipt reconciliation.

## Local checks

Run `node --import tsx --test tests/platform/commercial-google.test.ts tests/platform/standing-release-approvals.test.ts tests/platform/apple-wallet-offers.test.ts`. Run `node scripts/commercial-local-postgres.mjs --credit-top-ups` with `DOCKED_LOCAL_PG_MODULE` pointing to the pinned local embedded-postgres installation. The second command creates a disposable loopback database and exercises isolated receipt settlement, repeat delivery, balance, transaction history, refund and post-retirement reconciliation for both proposed products.

In a Capacitor-synced Android checkout, run `gradlew :app:generateStoreCommercialCandidateBuildConfig` with the default settings, then independently with each flag listed above. The generated `DOCKED_COMMERCIAL_PRODUCTS` values identify the four, five and six product IDs available to each build.
