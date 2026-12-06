# Player catalogue audit · 6 December 2026

The read-only production export contains 2,417 distinct sport and player ID pairs. The workbook retains each ID so support can reconcile overlapping catalogue records.

| Sport | Catalogue IDs | Rows flagged for review | Missing primary positions |
| --- | ---: | ---: | ---: |
| AFL | 554 | 6 | 0 |
| NRL | 337 | 3 | 0 |
| NFL | 1,009 | 67 | 0 |
| NBA, hidden from customers | 517 | 0 | 0 |
| Total | 2,417 | 76 | 0 |

## How to read the workbook

The Summary tab counts current primary positions. Each sport tab is sorted by current team, primary position and name. The first six data columns show production values. Review findings and recommended changes have their own columns. Each row retains its DOCKED ID, original activity status, catalogue source and source date where available.

The read combines commercial editions and registration events, roster candidates and permanent real-player registries. Commercial definitions supply current card positions when present. The current roster supplies team and registration where available. Card availability accounts for edition approval, remaining issue capacity, roster eligibility and issuance controls. Registry-only athletes and the private basketball catalogue have separate availability labels. The catalogue contained 1,366 players with commercial definitions. Synthetic entries and historical appearance records are excluded. [Read-only catalogue query](catalogue-export.sql)

Every row was checked for position codes and eligibility, naming anomalies, duplicate names and provider IDs, and differences between available DOCKED sources. Official season and club references were checked individually for selected records. An empty findings column means these checks raised no flag. It does not certify every athlete's current external position or club.

- Luke Jackson and Ed Richards are the two proposed corrections for this release. Luke Parker and Sam Flanders have separate 2027 position findings for product review. [2026 AFL Fantasy positions](https://www.afl.com.au/news/1459857/afl-fantasy-2026-every-player-position-and-price) · [2027 AFL Fantasy positions](https://www.afl.com.au/news/1645224/fantasy-2027-every-player-every-position/)
- Two AFL records named Bailey Williams have different provider IDs and clubs. In the NFL catalogue, 23 provider IDs each appear on two DOCKED IDs. Marketing those 46 rows as distinct people would overstate the catalogue. Preserve the IDs and investigate their dependencies before any consolidation.
- NRL club signings for 2027 and differences between NFL registry observations and stored card teams require a season or effective-date decision. A stored receiver or backfield role can also legitimately differ from its fantasy slot. The relevant sport rows record the evidence. [Warriors 2027 signings](https://www.warriors.kiwi/news/2026/08/10/mcintyre-signed-from-cowboys-on-two-year-contract/)

## Verification and internal delivery

The four production counts and content fingerprints matched across export reads. Automated checks reconciled every row's identity and current values, checked the team/position/name ordering, and validated all position subtotals. Desktop Excel opened all five tabs and rendered sample ranges for visual review.

The file **DOCKED Player Catalogue and Position Audit.xlsx** was attached once to the approved email to **support@docked.com.au** with subject **DOCKED – Complete Player Catalogue and Position Audit**. Microsoft Graph returned HTTP 202 at 12:21:56 AEDT on 6 December 2026, request ID `09c317b0-6f94-4868-9e0e-fa6f875a6bf6`. An exact-subject read of the recipient Inbox returned HTTP 403 `ErrorAccessDenied` with the scoped sender identity. The available support Outlook tabs could not be read. Recipient delivery remains unconfirmed.

The local workbook is stored under `research-output/customer-app-20261206/` in this worktree. The copy sent and the downloadable copy both have 299,441 bytes and SHA-256 `05b5c3c6fe6237c619965a005d4cd7206557903a9b435eaf00aee80d646111ae`. The workbook is excluded from deployment source.
