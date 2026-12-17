# Australian 2027 review · 17 December 2026

The source is Barry’s master workbook from the Player Pool Updates email. The digest in pool.json identifies the original XLSX. The row key is sport plus one-based Excel row. For reviews, development exclusions and departures the source is NRL Audit or AFL Update Summary. Historical audit worksheets do not override the two master sheets.

## Current status

This change is prepared locally. No production registration, draw permission, competition, member draft or existing card has been changed. The SQL migration must precede the app because the card queries use the season projection. Apply it to a disposable or approved staging environment first.

- 785 AFL entries, 109 dual positions and 236 candidate additions. The AFL club pages match the club and player for all 785 including 30 spelling and nickname variants. This verifies roster membership separately from fantasy positions, which come from the workbook. Hold the six additional club-list players outside this batch. Keep pending relists and dormant definitions on their existing controls.
- 493 NRL entries, 23 dual positions, 183 candidates with provisional eligibility and 28 Perth Bears. Cross-checks use the [NRL tracker](https://www.nrl.com/news/2026/01/01/2026-nrl-signings-tracker-the-latest-from-all-17-clubs/) and [Perth squad](https://www.perthbears.com.au/team/). A tracker match alone cannot confirm a Top 30 contract or a fantasy position. The Titans confirmed [Elijah Salesa-Leaumoana](https://www.titans.com.au/news/2026/12/09/emerging-knight-to-boost-titans-27-engine-room/) after the workbook’s squad snapshot. Preserve the existing ID and add this ninth transfer.
- The NRL tracker records Adam Elliott as retired. [Heath Mason](https://www.perthbears.com.au/news/2026/11/10/heath-mason-heads-west-to-join-the-bears/) and [Fletcher Baker](https://www.newcastleknights.com.au/news/2026/11/26/newcastle-knights-sign-clune-and-baker/) are on development contracts. These are the three exclusions that affect currently drawable players. Leave the 20 unresolved records alone, including the Warwick spelling conflict. Check Myles Martin before linking any new record.
- Sydney and St Kilda both have a Max King. Process the duplicate name through explicit identity review. Keep the two AFL Bailey Williams IDs distinct. Gold Coast’s Jamarra Ugle-Hagan needs a separate edition audit, with only an Ultra Rare definition at the time of review.

## Rehearsal and release

1. Run `node --import tsx scripts/australian-pool-2027/prepare.ts` to emit a transaction that rolls back. It has no database connection. Expect 854 existing players and 12 future-draw exclusions. No new definitions are created by this SQL. The initial queue contains 419 new, five registry-only and 20 unresolved players.
2. Confirm provider identity and rights for additions. Supply reviewed identity evidence and positions to `prepareDormantBatch` in batches of up to 200. This yields unconfirmed drafts for the existing owner workflow. Keep the original ID for registry records. Permanent draw activation requires the existing separate approval. Never derive identity from a name alone.
3. To add verified bindings, supply a JSON file as the final argument of prepare.ts using the validated links shape. The compiler checks the workbook row, team, name, positions and source. SQL checks for the matching approved real Rare definition. Replay skips identical rows and rejects conflicts. Reconcile the exact reviewed set before applying any authorised transaction. Release the migration and application together before applying data.
4. Only with approval, install the new season lineup with commercial_billing.enable_au_lineup_2027 for each sport. It checks eligible starter coverage, including a Hooker for NRL. Use the returned season version in new rounds only. Never migrate earlier competitions or rewrite stored selections. A third Edge appears in a vacant Flex spot. Otherwise the member sees a notice before their next edit.
5. Keep the old configuration and restore the previous app if a rollout is paused before adoption. Once new lineups or entries have been saved, do not delete season data or downgrade the position map. Review the affected entries first.

## Focused verification

Run `node --import tsx --test tests/platform/australian-pool-2027.test.ts tests/database/australian-pool-2027.test.ts` and `npm run typecheck`. Database tests use the repository’s isolated fixtures. Leave AUSTRALIAN_SALARY_TEST_DB unset for PGlite.
