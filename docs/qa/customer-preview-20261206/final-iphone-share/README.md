# Owner sharing on the final customer revision

Playwright WebKit 26.6 ran with an iPhone 13 touch profile on Windows at 390 × 844 CSS pixels. The optimized application served `644212f934e6ca1cfc466964812d10c5aebccec6`. Normal sign-in and real loopback HTTP and database services backed the owned card and the post.

1. The owner selected the Sydney ICON copy from [My Cards](01-my-cards.png), opened [Share](02-share.png) and saw only the two [eligible lounges](03-lounges.png).
2. After a real local sign-out and same-account sign-in, [Continue sharing your card](04-continue-after-sign-in.png) restored the draft. No message had been sent.
3. The owner chose Footy and tapped [Post card](05-ready-to-post.png). The server returned HTTP 200. The number of matching messages in Footy increased by exactly one. The [conversation](06-footy-post.png) rendered the correct Sydney guernsey, ICON rarity and serial 1 of 1.
4. The message survived a full reload, the draft cleared and switching to the second test account did not expose a new draft. Earlier messages in the screenshot are from separate deliberate acceptance runs.

During navigation, WebKit logged six access-control messages for background analytics, gameplay and wallet reads. The network log recorded canceled requests for all three paths. Each also returned HTTP 200 from the signed-in page. The share route, lounge stream and post remained functional. See the [recorded actions and checks](verification.json) and [independent member viewing the card](../sharing/07-second-member-footy.png).

