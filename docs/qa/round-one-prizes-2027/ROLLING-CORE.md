# Daily Core claim and Play navigation

The new public pack contains three distinct Core players in the chosen sport. The next claim opens exactly 24 hours after the last successful free Core claim by that member across AFL, NRL and NFL. At cutover, both earlier fixed-day and weekly receipts count. Existing sealed packs can still be opened. A missed day creates no extra entitlement.

Deploy the application and its database functions behind the inactive gates. Check the installed migration versions before applying any missing steps. The rolling migration `20261126084538_rolling_core_three.sql` builds on `20261124090000_daily_core_rewards.sql` and `20261124210000_weekly_core_claims.sql`. For a separately authorised activation, set `DOCKED_ROLLING_CORE_PACKS=true` and select only `rolling_core_enabled` in the commercial control row. The database excludes simultaneous calendar-day, weekly and rolling schedules. The existing global issuance gate and signed-in member eligibility still apply. Disable the rolling application and database gates to pause claims while preserving issued receipts.

The loopback PostgreSQL 17 run verified cutover from an actual earlier weekly receipt, six concurrent claims returning one pack, cross-sport retries, exactly 86,400 seconds until the next claim, atomic failure for unavailable supply, and unchanged finance and finite-rarity fingerprints. Two Edge browser tests passed for opening the three cards and recovering an earlier claim. The TypeScript check passed. All four focused prize/navigation tests passed, including the sport-specific links on Play for AFL, NFL and NRL.

Application commits `18b9c54a` and `394de348` are local release candidates. Production migration and activation are pending.
