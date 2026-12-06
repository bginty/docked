# Sharing an owned card to the Locker Room

The customer reported seeing refund functionality after trying to share an Isaac Heeney card. The December 5 production export and Git baseline `9ce1147b` contain the same sharing components. In a 360-pixel-wide touch browser, the baseline generated an external story image, then sent the card directly to Footy. It skipped the lounge picker. The captured baseline route was `/fantasy/social?channel=afl&shareCard=…`. The customer's exact refund redirect could not be reproduced.

## Customer flow

My Cards opens the owned copy. Share opens a destination sheet. Share to Locker Room offers the Main Lounge and the card's sport. **Post card** attaches it to the chosen conversation. The server reads the opened copy from the signed-in member's inventory and uses its approved artwork and rarity. A transferred, inaccessible or incompatible card still fails the server checks. Sharing or saving an image remains a separate action in the sheet.

The internal share uses client-side navigation and skips the 1080 × 1920 PNG export. The picker uses the existing admission check and renders eligible rooms without retrieving chats, mentions or online presence. The ordinary directory retains its existing features.

The Social page carries a validated copy ID through its sign-in link. If the existing proxy or native session guard drops the query on expiry, the same signed-in owner can explicitly continue the draft from the Locker Room directory in the same tab for ten minutes. Cancelling the attachment or posting clears the draft. The directory discards an expired draft or a draft belonging to another account. The browser service worker caches only its account-neutral offline document. The Android bridge's refund handler matches the exact refund-help pathname. The card flow uses same-origin web routes and does not require an external deep link or a personal-image upload.

## Evidence

The following screenshots use the actual customer components with synthetic ownership, a named Isaac Heeney fixture, and mocked transport. They contain no customer records. The before capture uses the baseline share components.

| Baseline | Customer branch |
| --- | --- |
| [External image preview](before-share-360.png) | [Destination sheet](after-share-360.png) |
| [Direct entry into Footy](before-direct-to-room-360.png) | [Eligible lounge choices](after-choose-lounge-360.png) |
| | [Card ready to post](after-post-draft-360.png) |
| | [Posted card and rarity](after-posted-card-360.png) |

The browser regression covers Footy, Rugby and Gridiron across Core, Rare, Elite, Ultra Rare, Legendary and Icon. It alternates between the sport lounge and Main Lounge, checks the selected copy, checks exactly one send, verifies the shared artwork and rarity, and checks the available width. File export and Android share-sheet behavior have separate fixture coverage. Production devices, accounts and messages were outside this test run.

The existing commercial social and Lounge database tests passed in disposable PGlite using the 198 tracked migrations through `20261205023203_lounge_room_presence_and_reactions.sql`, which includes every Lounge migration in the baseline. The unmodified full-branch migration fixture stops before the Lounge scenarios because its later wallet migrations reference an absent payout-requests relation. Adding historical withdrawals prerequisites encounters missing hosted Vault objects in PGlite. These fixture limitations remain relevant to a combined release rehearsal.
