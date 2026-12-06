# AFL position correction review

The official AFL Fantasy lists for both seasons put Fremantle’s Luke Jackson at ruck and the Western Bulldogs’ Ed Richards at midfield. DOCKED uses `RUC` for ruck in player records, eligibility checks and filters. Its AFL formation calls the slots `RUCK1` and `RUCK2`. [2026 AFL positions](https://www.afl.com.au/news/1459857/afl-fantasy-2026-every-player-position-and-price) · [2027 AFL positions](https://www.afl.com.au/news/1645224/fantasy-2027-every-player-every-position/)

| Canonical ID | Player | Production primary | Production eligible | Proposed primary and sole eligible position |
|---|---|---|---|---|
| e957fdd1-20e6-4046-a5e6-062d5c5d1d4b | Luke Jackson | MID | MID, RUC | RUC |
| e68030d9-06fe-4c12-a234-7ea1b04c3653 | Ed Richards | DEF | DEF, MID | MID |

## Cause and observed impact

The Wikimedia roster reviewer extracted multiple roles from career profile text in a fixed category order. The importer picked the first role as primary. This put midfield before ruck, and defence before midfield. The two positions and their original arrays propagated into approved edition definitions, season snapshots and the fixture-player registry. The November commercial player roster can record club and registration changes. Its current roster view has no position field. [Reviewer](../../../scripts/wikimedia-rosters/review.py) · [Catalogue builder](../../../scripts/build-roster-beta-catalogue.mts) · [Roster model](../../../supabase/migrations/20261122011302_commercial_player_roster.sql)

A read-only production check on 6 December 2026 found five limited-edition definitions, one commercial card row, two lifetime issues and zero open listings for each player. The lifetime counters include prior issuance. No existing Locker Room message referred to either canonical ID.

| Saved AFL team type | Editable records | Editable records selecting either player |
|---|---:|---:|
| Traditional personal team | 9 | 0 |
| All Star personal team | 1 | 0 |
| Upcoming round draft | 1 | 0 |
| Upcoming submitted entry | 1 | 0 |
| Upcoming rollover | 0 | 0 |

All 100 personal-team selections resolved to commercial copies. All 22 selections in the unlocked round draft resolved to the free Core identifiers. The live personal and round counts can overlap by member.

One of two locked or completed entries contained a selection in a former slot. A separate production SELECT read its complete original entry snapshot and returned SHA-256 `ef22f5057373682e43277a775368609c9f89c68699b7513944d132e2ff3d9422`. Repeat this check before and after release. The aggregate preflight checks personal drafts, round drafts, rollovers and submitted entries using permanent copy IDs, canonical IDs, free Core identifiers and weekly Core receipts. [Read-only preflight](impact.sql) · [Historical snapshot check](frozen-evidence.sql)

## Approval and release order

1. Obtain schema-review and CRM compatibility approval for the three database read functions and the isolated position table. The source hashes in the install proposal guard against function drift since the read-only production check. Compare the proposed market and collection reader hunks with other customer changes, including payments.
2. Rehearse the pair on an integrated isolated database with the actual deployed role grants. Run the application’s authenticated collection, Marketplace, player sheet, pack opening, Locker Room, Traditional, All Star and round-entry checks on that deployment. The local rehearsal below covers a smaller synthetic database and the real saved-team functions.
3. Following release approval, install the empty position registry and the guarded adapters. Apply the paired web patch to the approved integration branch and release those readers while the registry is still empty. Rollout must include every active server instance before populating the records. [Database proposal](install-proposal.sql) · [Paired web changes](web-readers.patch)
4. Run the aggregate preflight again. If an unlocked selection would become ineligible, identify its owner inside the existing authorised support workflow, advise them of the affected slot and the deadline, and give them time to replace or remove it. An operator can schedule the correction after a competition locks. Never publish a team, send a mass notice or auto-edit a draft as part of this correction.
5. Generate the review SQL with `node docs/customer-app/afl-positions/prepare-activation.mjs`. It writes SQL to stdout. The assembled transaction locks team saves briefly, reruns the aggregate preflight and stops on any incompatible editable lineup, unexpected name, club or source eligibility. It inserts the two canonical ID records. A repeat with the same records is idempotent. [Activation proposal](activate-data.sql)
6. Read back both records, confirm a new pack and an existing card resolve the same position, and spot-check the historical entry against its pre-release snapshot. Monitor query times on collection and round inventory. To roll back under a separate approval, remove just the two matching reviewed rows with the data owner. Roll back readers before removing their database dependency.

## Read paths and invariants

- Collection and Marketplace readers resolve position before SQL filtering, sorting and faceting. Detail views consume the same card. The web patch also projects the owned card on pack opening, swap choices and purchase review. An in-flight purchase review must be refreshed if its bound card snapshot changes, using the existing validation.
- Both personal team modes and the Fill Position picker receive cards from the authoritative personal-team function. That same function rechecks saved selections against current positions. A mispositioned editable personal team marks the player’s slot for review. Its owner chooses the replacement. The personal-team UI never updates the lineup until Save team.
- The active public round inventory resolves both primary and eligible positions before the existing SQL slot validator. The private legacy branch keeps its original treatment. Historical competition views continue to read the stored entry snapshot directly.
- Locker Room eligibility and ownership checks still run before snapshot creation. New attachments take their position from the current player record. The patched history reader resolves a card’s position for display while retaining the original message and card attachment.
- The release only adds current position facts and resolves them in read projections. Existing edition definitions, ownership, scarcity counters, serials, eligible sports, product rights and historical journal records retain their existing guards. Core issuance still copies its approved source edition and compares the original immutable snapshots. [Lifetime guard](../../../supabase/migrations/20261101120754_commercial_google_ledger.sql)

## Verification

Run `node docs/customer-app/afl-positions/rehearse.mjs --capture` from the worktree. The rehearsal uses an in-memory PostgreSQL instance, production-version function bodies and synthetic identities. It verifies the release aborts when a saved team needs correction, repeat activation, both team modes, the actual public inventory and slot eligibility, unchanged cards, definition immutability, unchanged locked scores, and role restrictions. The browser uses Edge by default or a browser executable set through `DOCKED_TEST_BROWSER`.

The 360-pixel captures render DOCKED's card component with the real before/after SQL results for two synthetic owned copies. They illustrate the reviewed correction. Full hosted acceptance, release approval and production activation are pending. [Before](before-cards-360.png) · [After](after-cards-360.png)
