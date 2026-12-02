# Deployment preparation verified on 27 November 2026

| Item | Verified value |
| --- | --- |
| Production baseline before and after staging | `dpl_9NZL3iEpDvcRK4bUwmUUJSVMyr74` |
| Reply-only source | `38aee698e46c32119e1968c5f05cb61f1157a5f4` |
| Reply-only web package, 1,099 files | `5510ff3c9e1d92f55adaa82f4d03b5c9ac90c1b0ca93c141c7c1428eae06b3b0` |
| Combined application source | `81cc0fb8131e4fdd28e83bf17d3e0cd92465d69a` |
| Combined web package, 1,107 files | `59d7da30fcbcbaa6935f37eca093fe16e42737c469c1ba2307d451da8d0fb2ba` |
| Separate migration | `20261124140000_finite_referral_campaigns.sql` |
| Migration SHA-256, canonical Git bytes | `bec4ed7e3394915885c32fd68259638c497bfdcb999179b880556d055ecad9a6` |
| Protected Vercel Preview, READY | `dpl_AND4ztEzdpkBSjKN7yQumTPcffXc` |

Web package hashes cover the sorted path and SHA-256 manifest of the application export. Both derive from the previously verified live export. Deployment credentials, operator procedures, tests and the separately applied migration are outside that export.

On the protected deployment, the rewards page returned HTTP 200 with the Standard-pack disclosure and closed-entry message. The referral panel returned HTTP 403 with the closed-feature response. The anonymous sender request returned HTTP 401. No notifications or rewards were issued. [Protected rewards page](https://docked-preview-f9kjy1i4o-briant-s-projects.vercel.app/rewards)

The Production compilation, TypeScript and targeted ESLint checks passed. Seven Edge browser cases passed, covering reply opt-in, background service-worker notification handling, referral recovery with entries open and closed, and the existing signup flow. All 26 selected database and platform tests passed, with zero skips. A separate stock PostgreSQL 17.11 fixture passed the eleven Core, Standard referral, concurrency and campaign checks. It used fictional accounts, cards and funding. The two pack reads were narrowed to stable columns after this rehearsal exposed a cached query result type changing across a migration.

Production readback found notification migration `20261122030105` and referral migrations `20261124093000`, `20261124120000` and `20261124121000`. The referral switch was off and the finite-campaign table was absent. The existing local sender key pair generated a signed, encrypted Web Push request offline. The database worker had no LOGIN and no devices were registered. Android Debug Bridge listed zero authorized handsets. Physical delivery, Production sender binding, Production migration and campaign opening are pending.

## Round 1 protected build and support inbox

| Item | Evidence from 27 November 2026 |
| --- | --- |
| Application source | `88c0093ada9f8c247e0e39b7338724548c4cad28` |
| Web package, 1,109 files | `3e302fa6e8df44e5abc1d64a818ca5525c0403d3576644cab082749d4d38965c` |
| Protected Preview | `dpl_GcRnowbZBPv4DUEx5M3AstsZ7DZJ`, READY |
| Existing Production alias before and after | `dpl_9NZL3iEpDvcRK4bUwmUUJSVMyr74` |
| Second pending migration | `20261127032823_round_one_referral_delivery.sql`, canonical Git SHA-256 `2a06cc848e12faded0a97977c12171e453c6461539fa869985bb7f4841801065` |

The Production build, TypeScript, targeted lint, 8 database unit cases, 26 mail tests and 3 Edge browser cases passed locally. A disposable PostgreSQL 17.11 rehearsal covered concurrent automatic delivery, account holds, the frozen reward sport, sealed pack custody, private reveal and the mail dispatch fence. Four competing delivery attempts produced one unopened pack.

Five protected hosted checks passed. Both rules pages returned 200, the member referral panel returned 403 with referrals disabled, and the anonymous push and pack delivery worker requests returned 401. The dated page displayed the four participating states, the 21 March 2027 close, maximum A$700 pool and closed status. [Protected Round 1 rules](https://docked-preview-j1x6v02j1-briant-s-projects.vercel.app/rewards/round-one-2027)

The Owner authorised one clearly labelled support test email. An isolated operator fixture passed the candidate winner message to the existing Microsoft Graph sender, with the example marked as fictional. A write-once local dispatch record guarded the only send. Microsoft accepted it at 03:47:59 UTC, request `3a877b96-e83f-4662-83f7-6a03ea034dad`. The authenticated Docked Support Outlook mail list showed the unread incoming subject `TEST ONLY | Docked referral pack | DOCKED-REF-20261127-01` at 14:48 Sydney time, together with the test reference and fictional-pack preview. No real member, entry or pack was created. The Graph sender's separate Inbox query returned 403 and its permissions were preserved.

The local database rehearsal, hosted closed-page checks and mailbox delivery are separate observations. At 03:53 UTC the shared Sydney Preview database reported 16 existing Auth accounts, 2 existing packs, an acceptance environment and closed issuance. It has no base referral policy, campaign table or automatic award table. No shared account, custody, schema, email function or feature setting was changed. A hosted test of an actual synthetic referral through automatic pack allocation and the hosted winner-notice queue remains outstanding. Prepare a compatible isolated hosted fixture and test-only sender binding before opening entries. Production still needs the reviewed two migrations and email function, the dated opening and readback of the entry controls.
