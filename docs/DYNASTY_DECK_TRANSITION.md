# Dynasty Deck transition

14 December 2026 · Appearance approved by both owners · Release pending

## What is ready

The new customer design builds separately from domain, store, sender and operator changes. Set `NEXT_PUBLIC_DYNASTY_DECK_PREVIEW=true` **only for a local or isolated preview build**. Leave both brand settings unset for the existing Docked build. Rebuild after changing this setting. It has no authority over routing, email delivery, registration, payments or access. The draft opts out of indexing through `publicSearchEnabled`. Keep any hosted preview private.

- `src/brand/customer-brand.ts` selects display names and an approved silver and blue nameplate. The D app icon and existing colour system stay in place.
- The home, signup, account, Play, card, pack, trading, social, referral and help surfaces use shared display strings. The website and PWA keep their current installation identifiers. Existing store links still open the current listings.
- The foil pack preview uses a removable label. Source artwork remains intact. Replace the label with approved print artwork once available. A dedicated 1200 × 630 link preview uses the approved nameplate and three existing collectible faces. Keep the established D icon. Review the embedded homepage phone image, splash art and store screenshots before release. Do not rewrite historic shares.
- The new customer build displays Dynasty Credits. The current build keeps Docked Credits. Product IDs, values, source ledger entries, historical messages and receipts stay intact. The public support address is independent of the automated sender and of all owner and staff identities.
- Email and app-store copy are **offline review material only**. The generated native label files are not installed or signed. The live email worker still uses its existing templates.

## Quickest safe sequence

1. Keep all three customer presentation switches unset on live infrastructure until approval. Review the effective date, disclosures, contacts and store changes. Recheck the latest customer release and merge only the reviewed changes.
2. After approval, a rebuild with `NEXT_PUBLIC_CUSTOMER_BRAND=dynasty-deck` and the preview switch off can display the new artwork on the existing host. This preserves original origin checks and avoids preview noindex behaviour. The setting alone never changes email, legal operator, payment identity, site URL or native clients. Remove the setting and rebuild to revert the web branding.
3. Independently review and schedule the mobile, email and browser changes below. Replace any pending legal text only following confirmation. Keep the existing app links and sender working through rollout. Retain both domains while previously issued links and installed clients depend on the old one.
4. Prepare a separate, reviewed production host binding for the new website. Do not set `SITE_URL` to the new domain alone. The existing production guard intentionally rejects it. Verify new and legacy origins separately in an isolated environment. Permit the exact new callbacks only after domain ownership, TLS, mail, cross-origin checks and operator approval. Never copy the entire local Auth configuration to a live project. Its historic site URL and signup defaults are not a statement of live settings.
5. Move the main website to the .com address and enable the .com.au and www redirects only after successful acceptance checks. Expect some returning web users to sign in on the new origin. Avoid a blanket redirect from the old site. Roll back only the affected component if needed.

## Customer labels and private handover rehearsal

Keep NEXT_PUBLIC_DYNASTY_DECK_PREVIEW=true for isolated previews. NEXT_PUBLIC_CUSTOMER_BRAND=dynasty-deck selects the new brand for a later approved build. Set NEXT_PUBLIC_DYNASTY_SUPPORT=true only after the public mailbox is ready. The public contact alone never selects a brand. Existing price offers use their original protocol text. Only canonical structured offers receive the new display label.

The following commands operate on local copies. Supply an owner-reviewed company-details.json as the argument to the preparation script. No command deploys, signs a release, sends mail or edits stored consent.

    node scripts/preview-dynasty-deck.mjs --future-operator
    node scripts/rehearse-dynasty-origin.mjs
    $env:NEXT_PUBLIC_DYNASTY_DECK_PREVIEW="true"
    node --import tsx scripts/prepare-dynasty-credits.ts <company-details.json>
    node --import tsx scripts/capture-dynasty-deck.ts --future-operator
    node --import tsx --test tests/platform/dynasty-credits.test.ts tests/platform/customer-brand.test.ts tests/platform/dynasty-deck-domains.test.ts tests/platform/dynasty-deck-handover.test.ts

Run the label tests in a fresh process with each combination of current brand, preview, new brand only and new brand with public support. No environment variables need to be saved. The generated files in tmp/dynasty-deck-preview/future-operator are private proofs. The website and company variant assumes the new website, new contact and operator are all approved. The default brand-only patch keeps the current operator. Pick one variant for review. Do not stack them.

The origin rehearsal generates isolated copies of the web guard, iOS routing and invitation logic, with no secrets or approval manifest. It confirms that the proposed application accepts only the exact new primary host in live mode and that the existing host still has its original binding. Review the separate copies before planning deployment. They do not provide a dual-host implementation.

Review the supplementary site notices, active promotion terms, consent versions, withdrawal forms and processor arrangements separately. Preserve previous approvals, previous invoices, account logins, billing IDs, sender authorisations and provider callback registrations. A fresh sign-in can be needed on the new web domain. Never forward verification tokens to unrelated hosts or redirect the entire old site.

## Offline preparation

`node scripts/dynasty-deck-handover.mjs` creates a new ignored review folder on every run. The manifest identifies the source commit and fingerprints. The mobile, browser and email patches are checked for forward and reverse application. They cover visible names, offline documents, push titles and customer email wording. They preserve identifiers, sender, addresses and callbacks. The scripts never apply the patches to the checkout or publish them.

The folder includes a blank company template. Supply only confirmed public details in a local copy and pass that file as an argument to regenerate the operator review. Keep the effective date in YYYY-MM-DD format. The format checks do not verify a registration. Review each document and sponsor separately. No text in accepted agreements, receipts or previous campaigns is automatically changed.

The callback plan lists the four supported paths on each host. The future-host fixture is for tests only. It models one isolated origin at a time and is excluded from the patches. Tests use synthetic recipients, verify both email-change links, open original and new links, submit confirmation forms to a simulated verifier and reject mismatched origins. They do not exercise real accounts, Graph delivery, DNS, hosted login, wallets, native store builds or purchases.

## Native release rehearsal

The website includes an older iOS configuration with only four credit products. Do not use that checkout to submit an iPhone build. The independent Apple release source is `bginty/docked-ios-build` at `1a51954`. Its six Apple identifiers include the 25,000 and 50,000 credit options. Update the existing app listings only.

Run `node scripts/rehearse-dynasty-mobile.mjs <path-to-clean-apple-release-checkout>` from a clean rebrand checkout with installed packages. The rehearsal copies tracked mobile sources into a new ignored folder, overlays the staged display strings, runs unsigned Apple preparation and Android Capacitor sync, and verifies the embedded name, app identifiers, six credit options, old entry URL and matching offline documents. It does not run Gradle, sign a binary, build in Xcode, make purchases or upload anything. Review `mobile-report.json`, `apple.patch` for the iOS repository and `mobile.patch` for the web/Android repository. The folders ending in `-sync` are disposable source checks only. Never release those folders.

Use the existing commercial Android command for a future production build. Only that Android variant adopts the same customer reconnect page as iOS. The other Android builds retain their preview or test labelling. Select fresh store version numbers at submission. Make a final check against the then-current store sources, signing profiles and listing ownership.

The browser capture also creates a 1024 × 500 Play feature graphic using the approved design. Check the artwork and updated listing copy with the named publisher before submission.

## Reproduce the review

From the repository root with dependencies installed, run the following in PowerShell. The second step needs local Edge and Playwright WebKit. The browser fixture uses local presentation components and a projection of the existing public product catalogue. External requests are blocked. No member account, API credentials or live site are needed.

```powershell
node scripts/dynasty-deck-handover.mjs
node scripts/preview-dynasty-deck.mjs
node --import tsx scripts/capture-dynasty-deck.ts
node --import tsx scripts/build-dynasty-phone-review.ts
node --import tsx --test tests/platform/dynasty-deck-domains.test.ts
node --import tsx --test tests/platform/customer-brand.test.ts tests/platform/dynasty-deck-handover.test.ts
$env:NEXT_PUBLIC_DYNASTY_DECK_PREVIEW = "true"
node --import tsx --test tests/platform/customer-brand.test.ts
Remove-Item Env:NEXT_PUBLIC_DYNASTY_DECK_PREVIEW
$env:NEXT_PUBLIC_CUSTOMER_BRAND = "dynasty-deck"
node --import tsx --test tests/platform/customer-brand.test.ts tests/platform/dynasty-deck-handover.test.ts
Remove-Item Env:NEXT_PUBLIC_CUSTOMER_BRAND
```

Review the output in `tmp/dynasty-deck-preview`. The seven sample emails use the staged worker with synthetic inputs and disabled links. Review the captured link-preview.jpg before copying it to public/brand/dynasty-deck. The new native display strings round-trip back to the existing source byte for byte when the product name is reversed. The store draft includes a transition message for members.

## Phone walkthrough

The build emits six static pages in `tmp/dynasty-phone` and an exact file manifest in `tmp/dynasty-files.json`. Only upload the manifest files to a protected Preview deployment. This output has no scripts or active forms. Browser checks use the exported pages in Chromium and WebKit at four viewport widths. Real accounts, receipts, raw project files, email workers and credentials are excluded. The sample emails contain review-only links and the existing operator footer.

## Decisions for the owner

1. The owner confirmed Dynasty Deck Pty Ltd, ACN 705 005 830, ABN 74 705 005 830, as the intended operator and sponsor. Confirm an effective date, exact provider contacts and the handover of existing obligations. Keep historical sponsorship records. The company registration date does not establish the cutover date.
2. The owner selected `dynastydeck.com` as the main address for the international brand. The new host rules send `dynastydeck.com.au` and both www names to HTTPS on `dynastydeck.com`, retaining the path and query. Activate only with the customer launch once the main address is serving the approved build. The old Docked domains remain independent.
3. The owner approved Dynasty Credits and confirmed inbound delivery to support@dynastydeck.com. Install the signature in the correct mailbox. Check replies, outbound authentication and the separate application sending permission. Keep both inboxes monitored.

## Domain observations

Read-only DNS checks on 14 December found both domains resolving to 3.33.130.190 and 15.197.148.33. Each www name pointed to its own apex. The .com.au name used ns17 and ns18.domaincontrol.com, the .com name used ns19 and ns20.domaincontrol.com. Both returned a DMARC record. Neither returned MX or apex TXT records. Neither appeared in the checked Vercel team domain inventory. Recheck authoritative DNS and the hosting project before changing anything. These observations alone do not establish mail delivery or an active deployment.

## Release sequence

| Stage | Work and validation |
| --- | --- |
| Operator | Confirm the responsible entity and dates. Prepare versioned terms, privacy, consent, competition, prize, support and withdrawal copy. Review provider accounts, tax and payout details separately. Retain old agreements, receipts and consent records. |
| Domains | Snapshot DNS and existing Vercel assignments. Verify ownership, attach only approved customer hostnames to the customer project, check TLS and exact hostname handling. Keep staff, preview and Apple review hosts independent. Retain the existing domain and certificates. |
| Mail | Set up receiving mail, forwarding and the sender identity. Check SPF, DKIM, DMARC and delivery to test accounts. Update Graph templates for account actions, invitations, referrals, withdrawals and notices. Test reply handling, unsubscribe and previously sent links. Do not substitute text in signed links or user-generated content. |
| Website | Review `config/hosted-production.json`, `src/core/hosted-production.mjs`, `src/server/public-search.ts`, Vercel routing, CSP, allowed origins, robots, sitemaps and canonicals together. Keep draft indexing disabled until the approved launch. |
| Sign-in | Review `config/supabase-production/config.toml`, site URL, exact callbacks, protected email-link destinations and auth workers. Test signup, password recovery, email change, referral attribution, SMS verification and sign-out end to end. Sessions and local storage belong to an origin. Allow for a fresh login on the new website. |
| Installed apps | Review `src/core/native-navigation.ts`, iOS AppStoreDestination, App.entitlements and DockedStoreConfiguration, Android MainActivity, EmailVerificationLink, assetlinks and Apple association files. Current clients expect docked.com.au. Ship compatible app versions before switching the links sent to users. Exercise installed and upgraded apps for both hosts, including push links, login and the wallet. |
| Stores | Update the existing listings, release notes, screenshots, support URLs and product display names after approval. Retain existing app IDs, bundle IDs, signing keys, deep-link scheme, purchase SKUs, receipt validation, push credentials and identifiers. Check app review accounts and sandbox purchases before release. |
| Traffic | Initially move only tested public GET routes. Keep old recovery, invitation, email verification, payment, API, webhook, unsubscribe, well-known and staff endpoints working on their original hosts. Do not forward arbitrary sensitive query parameters across origins. Verify old and new referral paths, sign-in rates, email completion and purchases separately. |
| Rollback | Retain the last working customer build, previous routing and mail settings. Restore the affected component independently if login, checkout, verification or delivery degrades. Maintain compatibility for links already issued by either brand. |

The app should continue to use the same accounts, teams, collection, transaction ledger and reward history. No account transfer or new customer database is part of this draft.
