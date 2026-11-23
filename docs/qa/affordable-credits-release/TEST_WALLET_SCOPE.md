# Installed Android v34 test wallet

November 23, 2026. The Founder approved one Google licence-test purchase per new product in one two-hour window and confirmed installation of Play internal version 34 (1.33). Both confirmations stand.

## Release and evidence

| Item | Verified state |
| --- | --- |
| Android | Internal release 34 (1.33), package `docked.fantasy`, signed bundle SHA-256 `e4c19129669397e8bb803431c665f9ac6b9039b3b7e3069dd85cb04a5bd4f367` |
| Google catalogue | `docked_credits_700_v1` at A$7 and `docked_credits_1900_v1` at A$19, both AU draft. Existing A$49 and A$99 options active. See play-read.json. |
| Customer web baseline | Source `7afcd34a549e52984d0b09c825ab71c02fd4d0f5`, deployment `dpl_76Ms8e8TehN8gJzUqtp1V2wJMy9d` |
| Test entry | Source `b0b42f46886f7178f9690761270d05cc65512f88`, protected candidate `dpl_6sMnPK4JAMmFtGocoMpCbydBfYSJ`. Unconfigured entry 404, login and policy 200, anonymous marketplace 401, both wallet reads 403. |
| Isolated backend | Protected Preview `dpl_6ATTK2vSEYedtTfNFJ78KYCspkMC`. Acceptance database migration `20261121062000` verified with both SKUs inactive and both original rows intact. |
| Backup | AES-256-GCM archive `6182561b03965475e074d0b23a9476bbfdb846bf1f35318cbbde40d3c68debda`. Restored offline, 603 protected tables matched. The new SQL was rehearsed twice and rolled back there. No Production migration applied in this operation. Refresh drift and backup as required at execution. |

The product candidate passed 18 focused billing, provider and pack-selection checks, two native unit tests, and a current-schema PostgreSQL fulfilment and recovery test. The latter exercised duplicate receipts, exact pack spend, recovery and refunds. A separate older fixture stopped at a missing roster function and is excluded from those results. The additional test-entry change passed ten transport/entry checks with zero skips, focused ESLint, TypeScript and the protected hosted build.

## Scope of the additional Production change

The installed app opens the live Docked origin. The prelaunch-only test entry refuses a site that is selling credits. The proposed route at `/profile/qa_topups` authenticates the current Owner session at MFA level two and checks the exact allowlisted Founder UUID. Its same-origin form opens an expiring tester session routed to one immutable, independently checked Docked Preview deployment. The route is disabled by default. During the window only the configured synthetic account may sign in through it. The transport strips Production credentials and blocks administrative, pack, and unrelated mutation routes. An expired test session keeps the exit control and fails closed for purchases. The existing Google verifier in Production continues to reject TEST receipts.

The bounded configuration comprises `DOCKED_TOPUP_TEST_TARGET`, `_OWNER`, `_EMAIL`, `_FROM`, `_UNTIL`, `_KEY` and `_OIDC`, each with the same `DOCKED_TOPUP_TEST` prefix. Bind the target to the independently verified protected Preview build, the preflighted test email and the identified Founder. Generate a fresh session key and use an unexpired provider-issued protection credential. Supply all values server-side. Build-scoped bindings and promotion must preserve the current production configuration for ordinary sessions. Each configured deployment must receive protected verification before promotion.

## Conditions before a device purchase

1. Prepare an unheld, verified synthetic wallet in isolated Preview. The original fixture has an active recovery hold and lacks a verified phone. Two other synthetic profiles are verified and unheld, but last accepted the October drafts and have no currently effective regional test policy. Configure the bounded isolated fixture, complete current terms through normal account setup, and verify the exact wallet and restricted runtime. Preserve the original hold.
2. Resolve how to reconcile Google notifications for precisely the two licence-test orders. The public notification endpoint currently dispatches to the commercial worker; an unknown receipt is retried awaiting a commercial binding. Record the TEST provenance and keep real refund processing healthy. No blanket suppression of unknown events or changes to real financial records. A change to the shared refund worker or adjustment to actual queue rows falls outside this test-entry deployment.
3. Recheck the live baseline, both existing offers, inactive gates for the two new public SKUs, and rollback to the previously verified deployment. The entry may be promoted inert. Arm the session only when the isolated wallet, notification handling and Founder are ready. Privately provide the specific test login.
4. In the installed app verify the TEST banner and the two expected products. The Founder personally confirms once per SKU only with Google's explicit test payment method. Verify the two account-bound TEST receipts, amounts, fulfilment, acknowledgement, and a balance increase of exactly 2,600 isolated credits. Check the Production ledger for zero corresponding credits. Stop on a real payment method, a missing TEST banner, an incorrect price or an unexpected receipt.
5. Close the test window after completion or failure, remove the temporary bindings, turn off isolated acceptance and verify the ordinary wallet and release baseline. Return new Google options to inactive if public release is not proceeding. Keep orders and reconciliation evidence. Rollback does not undo an already accepted Google order. Public sale and public Android promotion follow successful acceptance.
