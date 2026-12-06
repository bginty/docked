# A$250 Google Play credit package

The proposed Australian one-time consumable for `docked.fantasy` is `docked_credits_25000_v1`. The reviewed product input is in `config/proposed-google-credit-product.json`. At one AUD cent per credit, its GST-inclusive price is A$250.00 for 25,000 in-app credits. Use a single `buy-au` purchase option, Australia only, with quantity one and no bonus, discounts, rental, pre-order or additional regional availability. [Google Play one-time products](https://developer.android.com/google/play/billing/one-time-products)

## Current availability

On 6 December 2026, the production read-only catalogue contained approved Google and Apple packages for A$7, A$19, A$49 and A$99. A Google Play Developer API read of `docked_credits_9900_v1` confirmed the active A$99 AU option. The corresponding read of `docked_credits_25000_v1` returned HTTP 404.

The existing standing Google approval covers four packages. New checkout and first receipt fulfilment both require the exact five-product approval and an approved row matching the new ID, version, credit amount and AUD cents. Ordinary Android builds retain their four-product list. This branch includes no catalogue data mutation or billing activation. The browser wallet uses the existing store availability message. Apple has a separate catalogue and approval.

## Evidence required for release

1. Confirm the A$250 purchase fits the existing account and provider spending limits. Obtain commercial and pricing-disclosure sign-off. Preserve the existing AU, age, consent, phone, account hold and rate controls.
2. Configure and verify the one-time product with Google Play. Use an isolated billing candidate built with `-PdockedTest250CreditProduct=true`, a license tester, a test payment method and an acceptance ledger. Confirm exact localized price, cancellation, pending settlement, server verification, replay, refund and reconciliation on a device. A client callback alone cannot grant credits.
3. Coordinate the production change with the CRM release. Under separate release approval, stage the exact product row and reviewed five-product catalogue approval together with the verified Android build and any required published pricing disclosures. Only then allow customer checkout.
4. To withdraw the option, retire the product and restore the four-product approval. Keep bound receipt reconciliation available for delayed refunds. Preserve historical journals and lots.
