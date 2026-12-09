# Gridiron postgame release

The owner confirmed permission on 7 December 2026 to collect nflverse postgame statistics and calculate Docked fantasy points. This implementation uses completed regular-season results and a manual owner action for 2026, starting in week 13. The original beta permit and collector schedules are independent.

## Activation

1. Confirm the application and staff deployment bases, the latest recoverable production backup, and the intended project. The database additions are in `supabase/migrations/20261207114000_gridiron_round_scorecards.sql`. Apply this single reviewed migration to the intended target.
2. Supply the protected 7 December opening capture to `scripts/gridiron-opening-input.ts` and the matching reviewed calendar. Verify the four nonempty Round 13 teams, 13 slots, earliest kickoff and generated private SQL before running it. Subsequent imports must match the original capture. Keep member, card and generated SQL files private.
3. Prepare both builds. Enable `DOCKED_GRIDIRON_MANUAL_REFRESH=true` on the application API and the staff dashboard. It requires the existing owner role, current session and MFA. Select the approved calendar weeks for publication in the database after verifying kickoff times. The member feature can remain off while the first import is checked.
4. Use the approved 13-game source capture for the opening import. Check 8 scored players out of 12 unique selected players, 9 scored slots out of 13, and totals of 71.61, 21.16 and 10.80 in Traditional, and 24.50 in All Star. Later owner runs can include new completed games and published stat corrections.
5. Enable `NEXT_PUBLIC_DOCKED_GRIDIRON_ROUNDS=true` in the member build. Check the round and season standings from Play and verify that pending scores, player-card backs and kickoff locks work. Check both owner dashboards.

## Game day and recovery

On either owner dashboard choose the round and select **Update postgame scores**. The source must have published a completed game result and a matching weekly player line. Every run records who initiated it and when. A five-minute round-wide cooldown limits duplicate requests. **View last check** reads the saved receipt. There is no scoring cron, and visiting Play reads stored scores.

Switch off the manual flag to suspend imports. The member build flag or the previous customer deployment restores the earlier Play UI. Previous verified scores remain in the database after a fetch failure. Review the source and rerun after a correction. The dashboard records errors without exposing customer selections. These changes do not issue prizes or change customer balances.

## Rolling player locks

A published round uses individual locks once its verified calendar is installed. Generate the calendar with `python scripts/gridiron-kickoff-calendar.py 2026 14 15`. It compares the NFL’s published UTC fixtures with nflverse’s Eastern-time schedule and matches GSIS roster identifiers. Bind one round object at a time as the JSON parameter in `scripts/operations/gridiron-apply-verified-calendar.sql` through the existing release process. Recheck ahead of kickoff and after announced fixture or roster changes. The importer rejects changes that cross an existing lock. There are no fixture fetches on customer requests.

Members need a nonempty entry in that format before the first scheduled kickoff. Each selected copy stays in its slot at that player's scheduled kickoff. Previously entered teams may then fill empty slots or swap two unstarted players. A verified bye has no scoring game and stays movable until the last kickoff. A player without a verified fixture locks at the round's first kickoff. Round 13 keeps its original scoring and ownership cutoff.

To pause edits for one configured round, set `rolling_edits_paused=true` on its `public_gameplay.gridiron_weeks` row. The server rejects new saves and Play hides editing. Switch it back to `false` to resume with the same deadlines. Keep the verified game times and historical entries for scoring. Never remove a calendar or change ownership cutoffs after kickoff as a rollback.
