# Locker Room and Play Field

The combined web release is staged at deployment `dpl_4xA183x5TeKCATZteehTA3g5fXuG`. Its application commit is `fa705ae94f2c8d6b0d2493417e4a490506e7124b`. The previous live deployment is `dpl_BjhfbSBqp11Mpm2tktogb1Jhjf8F`, source `7a4bee094c0a60547ee98bf7f96bad719f5676e1`. The adjacent manifest identifies the eight migration files by their Git byte hashes.

The candidate reuses existing member admission, moderation, pack reveals, collection sharing and private team drafts. It preserves the live email verification repair. Drafts use the member's opened, available cards and have separate revisions by sport and format. Saving a draft does not enter a round. The release leaves the existing cron configuration intact and background push disabled.

## Verified before schema installation

- The hosted build reached READY. Anonymous history and lineup requests returned 401. Anonymous event-stream access returned 403. The push worker required authentication.
- The integrated browser harness passed at 390 and 1440 pixels. Manual selections survived auto-fill, formats saved independently, a reload restored the saved team, and the existing card share button opened a sport-specific Lounge link for that copy. These tests used synthetic API responses.
- The two Lounge contract/database tests passed. Full repository lint exited successfully.
- Read-only Production checks found zero enabled competition rounds across six prepared rounds. Three current profiles satisfied the checked regional, phone and social criteria. The Australian Play Data safety listing contained Other in-app messages.
- The operator fingerprints protected financial, card, custody, account, role and gameplay records before any schema change. The new RLS-protected member admission switch starts closed.

## Rollback

Before changing the live alias, verify its source, the exact staged build, private admission, cross-member delivery and personal draft persistence. If a check fails, close member admission and retain the previous live build. After promotion, if a rollback is needed, close Lounge admission and restore the previous compatible application after checking for intervening changes. Preserve message and moderation history, saved teams, card serials, custody and financial journals. Never restore an old customer-state snapshot over legitimate activity.

