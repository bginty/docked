# Dynasty Deck transition

Working draft · 14 December 2026 · Customer brand only

## What is ready

The existing customer experience can render as Dynasty Deck. Set `NEXT_PUBLIC_DYNASTY_DECK_PREVIEW=true` **only for a local or isolated preview build**. Leave it unset or false on ordinary builds. Rebuild after changing this setting. It has no authority over routing, email delivery, registration, payments or access. The draft opts out of indexing through `publicSearchEnabled`. Keep any hosted preview private.

- `src/brand/customer-brand.ts` selects display names and a temporary silver and blue nameplate. The D app icon and existing colour system stay in place.
- The home, signup, account, Play, card, pack, trading, social, referral and help surfaces use shared display strings. The website and PWA keep their current installation identifiers. Existing store links still open the current listings.
- The foil pack preview uses a removable label. Source artwork remains intact. Replace the label with approved print artwork once available. The illustrated homepage phone, historical share images, launch art, cached offline screens, social image and store screenshots need a final artwork pass. The square D icon stands in for the new social banner.
- This draft keeps existing product names such as Docked Credits, support addresses, invoices, published policy documents, previous notices and stored account names. No customer data was rewritten. The owner dashboard, CRM, staff host and privileges stay separate.
- Email and app-store copy are **offline review material only**. The generated native label files are not installed or signed. The live email worker still uses its existing templates.

## Reproduce the review

From the repository root with dependencies installed, run the following in PowerShell. The second step needs local Edge and Playwright WebKit. The browser fixture uses local presentation components and a projection of the existing public product catalogue. External requests are blocked. No member account, API credentials or live site are needed.

```powershell
node scripts/preview-dynasty-deck.mjs
node --import tsx scripts/capture-dynasty-deck.ts
node --import tsx scripts/build-dynasty-phone-review.ts
node --import tsx --test tests/platform/dynasty-deck-domains.test.ts
node --import tsx --test tests/platform/customer-brand.test.ts
$env:NEXT_PUBLIC_DYNASTY_DECK_PREVIEW = "true"
node --import tsx --test tests/platform/customer-brand.test.ts
Remove-Item Env:NEXT_PUBLIC_DYNASTY_DECK_PREVIEW
```

Review the output in `tmp/dynasty-deck-preview`. The seven sample emails use synthetic inputs and have links disabled. The new native display strings round-trip back to the existing source byte for byte when the product name is reversed. The store draft includes a transition message for members.

## Phone walkthrough

The build emits six static pages in `tmp/dynasty-phone` and an exact file manifest in `tmp/dynasty-files.json`. Only upload the manifest files to a protected Preview deployment. This output has no scripts or active forms. Browser checks use the exported pages in Chromium and WebKit at four viewport widths. Real accounts, receipts, raw project files, email workers and credentials are excluded. The sample emails contain review-only links and the existing operator footer.

## Decisions for the owner

1. Confirm the exact registered name, ABN, ACN if applicable, effective date, business contact details and whether the operator is changing or only the trading name. Confirm which entity is responsible for existing accounts, credits, withdrawals and prize obligations.
2. The owner selected `dynastydeck.com` as the main address for the international brand. The new host rules send `dynastydeck.com.au` and both www names to HTTPS on `dynastydeck.com`, retaining the path and query. Activate only with the customer launch once the main address is serving the approved build. The old Docked domains remain independent.
3. Confirm the preferred support and sending addresses, credit display name and final logo. Keep old inboxes monitored during the switch. No addresses on either new domain are advertised yet.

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
