# Gridiron postgame release

The owner confirmed permission on 7 December 2026 to collect nflverse postgame statistics and calculate Docked fantasy points. This implementation uses completed regular-season results and a manual owner action for 2026, starting in week 13. The original beta permit and collector schedules are independent.

## Activation

1. Confirm the application and staff deployment bases, the latest recoverable production backup, and the intended project. The database additions are in `supabase/migrations/20261207114000_gridiron_round_scorecards.sql`. Apply this single reviewed migration to the intended target.
2. Supply the protected 7 December opening capture to `scripts/gridiron-opening-input.ts` and the matching reviewed calendar. Verify the four nonempty Round 13 teams, 13 slots, earliest kickoff and generated private SQL before running it. Subsequent imports must match the original capture. Keep member, card and generated SQL files private.
3. Prepare both builds. Enable `DOCKED_GRIDIRON_MANUAL_REFRESH=true` on the application API and the staff dashboard. It requires the existing owner role, current session and MFA. Select the approved calendar weeks for publication in the database after verifying kickoff times. The member feature can remain off while the first import is checked.
4. Use the approved 13-game source capture for the opening import. Check 8 scored players out of 12 unique selected players, 9 scored slots out of 13, and totals of 71.61, 21.16 and 10.80 in Traditional, and 24.50 in All Star. Later owner runs can include new completed games and published stat corrections.
5. Enable `NEXT_PUBLIC_DOCKED_GRIDIRON_ROUNDS=true` in the member build. Check the round and season standings from Play and verify that pending scores, player-card backs and kickoff locks work. Check both owner dashboards.

## Game day and recovery

On either owner dashboard choose the round and select **Update postgame scores**. The source must have published a completed game result and a matching weekly player line. Every run records who initiated it and when. A five-minute round-wide cooldown limits duplicate requests. **View last check** reads the saved receipt. Visiting Play reads stored scores. The optional scheduled job shares the same cooldown and scoring checks.

### Optional automatic postgame checks for 2026 Rounds 15–18

The schedule and weekly player file publish independently. A final with no player rows stays pending. The owner panel shows how many completed games lack player stats. A missing individual line still needs the normal non-participant review. Never infer a zero from a delayed file.

1. Apply `20261218051638_gridiron_postgame_autocheck.sql` to the reviewed target. It retains the existing owner functions, adds a separate scheduler role with login off and limits that role to claiming and finishing scheduled jobs. Scheduled receipts have a null actor. No member credentials are used.
2. Enable login for `docked_gridiron_scheduler` with a generated secret held in the deployment secret store. Give only the production customer project its TLS database connection in `GRIDIRON_SCHEDULER_DATABASE_URL`. Keep the existing `CRON_SECRET` (at least 16 characters) and use `DOCKED_GRIDIRON_AUTO_REFRESH=true` for activation. No new public environment variables are required. Leave the staff deployment and owner MFA flow alone.
3. Check that the production schedule calls `GET /api/gridiron-scores/scheduled` every five minutes. It checks one due round per invocation. Collection starts two hours after the opener. Checks run frequently in the 2–18 hour window after kickoffs and hourly in gaps, with a five-minute cooldown shared across manual and automatic runs. If times are missing, check frequently from the opener plus two hours. Catch-up ends 72 hours after the last kickoff, allowing four days from the opener for unconfirmed times. Unpublished or finalised rounds are skipped.
4. Expect 204 when idle and 200 with the round and pending game count on a successful check. A failed check returns 503 and the next eligible run retries. Confirm in **View last check** that pending coverage clears once the weekly file contains the final game. The provider can take hours after a result to publish its player file.
5. To pause automatic collection, disable the schedule or set `DOCKED_GRIDIRON_AUTO_REFRESH=false` and redeploy. Existing scores and the owner button remain available. No scheduled checks run in Preview.

Switch off the manual flag to suspend imports. The member build flag or the previous customer deployment restores the earlier Play UI. Previous verified scores remain in the database after a fetch failure. Review the source and rerun after a correction. The dashboard records errors without exposing customer selections. These changes do not issue prizes or change customer balances.

## Round carry-over and the end of the 2026 regular season

Apply migration `20261211003000_gridiron_team_carry.sql` to install carry-over with each round switched off by default. After checking the NFL schedule and the intended environment, run `scripts/operations/gridiron-2026-publish-final-rounds.sql` as one transaction. It publishes Rounds 16–18 on their existing selection windows and corrects the unpublished Week 18 placeholder. If an unexpected cutoff or an existing Week 18 entry prevents the correction, the transaction stops. Recheck the schedule after the NFL announces flex changes.

Activation starts each unlocked format with the member's most recent entered team in the same season. A later edit propagates until an explicitly edited team or a locked round is reached. The normal scoring path checks who held the card at kickoff. No scheduled job or member visit is required. Manual submissions, published scores and the existing lock mechanism retain their own rules.

To stop further propagation, set `carry_teams=false` on the affected future round or rounds. Already entered teams remain available to their owners. Review any disputed entries individually before changing them. The web release can be reverted independently. The Australian free-round picker reuses eligible cards from the previous entry and retains explicit competition confirmation.
