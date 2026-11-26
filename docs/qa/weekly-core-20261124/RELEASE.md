# Weekly Core packs

The release adds a free pack of nine distinct Core players to commercial Packs. Each eligible member can choose AFL, NFL or NRL. The next claim becomes available 168 hours after the successful claim across all three sports. Missing weeks does not accumulate claims. The member can reopen the saved pack through the weekly panel or pack history.

## Deployment

Based on source `1a72ee7b3061959e75bfbc02908253f4fa87e6a7`. Production already recorded migrations `20261124090000`, `20261124093000`, `20261124113000`, `20261124120000` and `20261124121000`. Their source is restored from the earlier implementation to reconcile migration history. Only `20261124210000_weekly_core_claims.sql` is new for this feature. The migration starts with `weekly_core_enabled = false` and performs no issuance. At baseline the daily gate was off and there were zero commercial Core reward claims.

Stage the application and migration with the weekly gate closed. Before activation verify the migration checksum, an appropriate backup and restore, current currency and issuance reconciliation, applicable commercial roster and source permission for at least nine distinct Rare definitions in each enabled sport, and that the daily gate is closed. The server setting is `DOCKED_WEEKLY_CORE_PACKS=true`. Activation also requires `commercial_billing.control.weekly_core_enabled=true` and the existing issuance permission. A database constraint prevents simultaneous daily and weekly gates. To stop claims immediately set `weekly_core_enabled=false`. Keep issued cards, receipts and audit records for recovery.

## Verification

- The native PostgreSQL 17 fixture ran on loopback with synthetic members and cards. It checked the feature-off and daily-gate interlock, current session, identity/retirement and internal QA exclusions, a disabled account, blocked direct issuance, unsupported sport and supply shortage without a partial pack. Six concurrent requests for each of two claim generations produced exactly one pack per generation. Replaying an old request after three weeks returned the original receipt. The next cooldown measured exactly 604,800 seconds.
- Each tested pack contained nine distinct Core players with permanent serials and ownership events. Only an opened reward pack passed the Marketplace pack-origin check. Another member could not open it. Reopening returned the same nine card IDs. Finite rarity issuance and financial records matched their pre-claim fingerprints.
- `tests/browser/weekly-core-shop.test.ts` exercises two HTTP responses in Edge. A claim with no visible recent pack history must find its saved pack by ID, open it and display all nine cards. A delayed replay must open the originally awarded pack and show the newer cooldown separately. The browser fixture mocks the API. The native database fixture exercises the actual server receipt query alongside the rolling-claim SQL.
- `npm run typecheck` and `git diff --check` passed. Hosted staging and Production activation belong to the combined release. No commercial pack was claimed in Production during these checks.
