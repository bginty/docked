# 2026 player averages

The single import file covers all 1,366 player identities in Docked's Production card catalogue on 26 November 2026. A read-only catalogue query and the import template matched by sport, count and digest of sorted player IDs. The update serves card backs, collection sorting and filters, and team selection. Card editions keep their original season.

| Sport | Verified | Unavailable | Scope |
| --- | ---: | ---: | --- |
| AFL | 515 | 36 | All 207 home-and-away games |
| NRL | 314 | 16 | All 204 premiership games in rounds 1–27 |
| NFL | 461 | 24 | All 163 regular-season games through Week 11 |

### Scoring and identity checks

- AFL uses Docked's existing event weights. Subtracting all 11 finals, including both wildcard games, reconciled to 9,522 player appearances. Kicks plus handballs equalled disposals for every player. The two Bailey Williams records retained their separate source identities. [2026 totals](https://afltables.com/afl/stats/2026a.html) · [Finals and season results](https://afltables.com/afl/seas/2026.html)
- NRL uses the final NRL Fantasy round scores. Each player's points and appearance count reconciled to the official season total and an independently archived copy. All scoring appearances joined to the official match centre by player ID and round. Twenty match-centre fantasy-point values differed from the final Fantasy scores across the source population. The Fantasy scores determine the displayed score, while each underlying stat uses the same player's actual match appearances. The issued “Ashton Warwick” card's stored profile reference identifies Aston Warwick of the Roosters. His one game produced 44 points. [Final score archive](https://github.com/tspen/nrl-fantasy-player-data/tree/c7ded5241e462ea8298ed9d49febe328b30c925a) · [Official draw](https://www.nrl.com/draw/?competition=111&season=2026) · [Warwick profile](https://www.nrl.com/players/nrl-premiership/roosters/aston-warwick/)
- NFL uses Docked's existing offensive full-PPR weights for QB, RB, TE and WR. It includes scoreless appearances with recorded offensive, defensive or special-teams snaps. Player-week scoring inputs reconcile to the season aggregate before cutting at Week 11. The first Week 12 scoring rows had arrived, but snap coverage stopped at Week 11. Six kickers are outside this scoring model. Eighteen other NFL cards lacked a qualifying verified appearance. [Player statistics](https://github.com/nflverse/nflverse-data/releases/tag/stats_player) · [PFR snap counts via nflverse](https://nflreadr.nflverse.com/reference/load_snap_counts.html)
- All 76 unavailable scores are blank in the CSV. Each verified record includes an appearance count and at least eight per-game statistics. The app retains valid zero and negative scores.

### Verification and release scope

The offline builder reproduced the three sport datasets. Reimporting the single CSV into the November 23 baseline reproduced all 1,290 scores, per-game statistics and appearance counts. Reimporting into the new baseline preserved the NFL centipoint totals, including negative rounding ties. The six card-data tests exercise identity, presentation, score ordering and the actual season snapshot. Real Edge card flips at 360 and 412 CSS pixels exercised all three sports, unavailable rows, retry after failure, cached flips and edition-strip clearance.

The candidate is based on `44e8f2d0249d0c79c26323928f0602183bb5ac98`. Next.js exposed an existing optional page-argument type on the onboarding route during the production build. The page now accepts the framework’s props object and still handles absent search parameters. All three existing signup-essentials browser checks passed. The candidate requires a web deployment. It contains no database migration or change to permanent issuance, custody, competition scoring or balances.

| Artifact | SHA-256 (LF) |
| --- | --- |
| Docked-2026-season-averages.csv | `1a7cab35896b3f08072f9419221e2a94468c97c1d86b2adb47c5e7eb81e1a55c` |
| config/public-player-averages.json | `8cd641562d4c962de43dc250ad4782e4b220e23f31e6ce5af97505d57cf3845e` |
| public/data/season-averages/nfl-2026.csv | `45612314fa5df18ea45db6d235f9f53e365ddbfcdaffb5cad50567b010548df6` |
