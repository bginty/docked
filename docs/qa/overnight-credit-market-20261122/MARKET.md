# Closed-loop Marketplace, 22 November 2026

Production starting point: c6056d477e3d2ff8600236db7a2d583a281d2707 on dpl_FFqkK4x67aQp4GvbPHrt4iX7YV6g. The site uses a Capacitor Android client. The rollout targets the existing application and AU audience.

## Release decision

Hold both settlement modes. Read-only Sydney Production checks returned 158 commercial copies and 158 custody events, zero ownership discrepancies, zero unbalanced journals and zero listings. Lifetime supply reconciles across 6,585 definitions: 888 historical issues + 30 bridge issues + 158 commercial copies = 1,076. The single commercial funding receipt is in REVIEW with an open recovery case. No verified root credits qualify. Of 30 commercial packs, 27 were Owner awards and three had credit funding. Award and disputed funding cannot establish trade eligibility. These counts are observations and must never be reset.

The later November commercial decision and listing trigger agree on 5%, half-up, capped at 2,000 credits without a minimum. A 1,000-credit sale nets 950. One completed 1:1 swap charges the proposal creator 50 credits. Counters are new proposals. Cancellations, declines and expiry charge zero.

## Implementation

Integrated the previous fixed-price candidate into the current live application's source tree. The candidate uses eligible original Play purchase lots or explicitly closed-loop resale lots backed by those verified roots. Every new sale lot has a distinct closed-loop-v1 source. The pending cash branch recognises only its own sale source format. Preserve these distinctions in any future withdrawal implementation. Refunds leave historical custody and journals intact. Issued copies from a pack with ineligible or missing funding are excluded. Provider purchase verification still separates TEST from commercial receipts.

The additive migration introduces separate database switches, reservation enforcement, immutable offer terms and a private transactional activity outbox. Sale and swap use the same transaction lock. The maker reserves the offered card, the recipient keeps control of a requested listing until settlement. Completion checks ownership and funding, charges and journals the fee, transfers the two issued copies and records custody in one transaction. The inbox supports incoming, outgoing, counters, decline, cancellation, expiry and receipts. History views and cancellation must remain available after a pause.

## Release gaps and rollback

Synthetic acceptance uses native disposable PostgreSQL and isolated browser member contexts. Hosted authentication for two independent **synthetic** members, actual restricted-role hosted reads and installed-device trade flows still need verification. The existing hosted billing acceptance admission is tied to a single test identity. No live customer is a substitute. The outbox records private activity; background notification delivery and exhaustive race/lineup lock acceptance still require verification. Do not use live credit or cards as test assets.

The November 21 Console record covers in-app purchases, random items and member interaction, and records that customer trading was disabled when submitted. Confirm the actual listing/reviewer description covers fixed-price purchases and swaps and updates any answers that change. Play Billing remains the only paid credit acquisition method. Google's Payments policy addresses digital currency and peer-to-peer payments separately and does not expressly classify this second-leg sale. No written Google determination has been obtained. No blanket Google-support response or new AAB has been assumed. Preserve managed publishing. [Payments](https://support.google.com/googleplay/android-developer/answer/9858738) · [Rating changes](https://support.google.com/googleplay/android-developer/answer/9859655).

No marketplace migration, public repo upload, transfer activation, withdrawal or Play change was executed. For an eventual release, verify a fresh encrypted backup and isolated restore, freeze app and SQL, reconcile counts against current activity, stage with all three switches closed, and stop independently on any failed prerequisite. Pause new settlement on incident and retain completed receipts. Never roll back customer transactions by restoring a snapshot.
