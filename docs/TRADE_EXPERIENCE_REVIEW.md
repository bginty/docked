# DOCKED player trading review

## The first change I would ship

Give each negotiation one home. From Market, My Cards or a phone alert, a player should land on the **same deal**, see the exact card copies, know whose turn it is, and resume where they left off. Today, someone who sends a price offer and then opens **Trade inbox** can see “No incoming or outgoing offers” while their offer is sitting in **Marketplace messages**. That makes a successful send feel like a delivery failure.

## Walking through today's commercial Market

| Player's goal | What Docked already does | Where players lose the thread |
| --- | --- | --- |
| Buy at asking price | The buyer reviews the price and available credits, confirms, and can find a transaction receipt in Activity. The seller can see the sale. | The item, conversation and receipt are separate destinations. Returning from Activity should reopen the completed deal with the exact copy and price. |
| Sell a card | Start from an owned card. The listing flow quotes the seller fee and net proceeds. My Listings supports repricing and cancellation. Core cards use swap rules. | A collector deciding whether to list needs the identifying copy, eligibility, fee, net credits and any lineup impact together. Surface the actual reason when that copy is unavailable. |
| Negotiate a price | A buyer's lower offer is a private suggestion. The seller can reply or issue a private price. That price lasts up to 24 hours while the listing and revision remain eligible. The buyer reviews and confirms the purchase. | A seller who agrees has to open a disclosure and type the buyer's price back in. The suggestion and the executable private price look like variations of the same offer. There is no first-class decline for the buyer's suggestion. |
| Swap cards | The collector can start from My Cards or a listing. Both sides see the copies, and an incoming swap supports accept, counter and decline. The sender can cancel. The inbox shows expiry and who pays the fee. | The swap row has no direct conversation or visible counterparty name. The counter picker offers another card from your inventory for the incoming card. It is awkward to ask for a *different card from their side*. |
| Talk about a deal | Listings already support private buyer–seller chat, including swap-only listings where eligible. The listing thread has report and block controls. | A swap offer and its listing conversation have different identities. Navigating away to explain a counter loses the offer context. Closed private prices use a generic closed label. |
| Find an offer again | Price-offer alerts can open a listing conversation. Swaps appear in Trade inbox and sale receipts in Activity. Alert delivery also depends on device permission and provider delivery. | The swap list is capped at 100 and the conversation list shows the latest 100. Neither offers a next page for older deals. There is no single list of decisions waiting on me. |

## What to borrow from other games

Steam lets the recipient accept, decline or counter an offer. When an item becomes unavailable, the offer becomes inactive. For Docked, keep the last agreed card copies and price visible, show exactly what the counter changed, and close the old terms as soon as the new version takes effect. [Steam Trade Offers](https://help.steampowered.com/en/faqs/view/1115-91c5-050c-1d60)

Pokémon TCG Pocket lets players see wishlisted cards from their counterpart's trade screen. That solves the question a collector actually has when browsing a large collection: “Which of my cards would this person want?” For Docked, start with optional wanted players or positions and a **Matches their wishlist** filter. Put duplicates and cards the owner marked available ahead of unrelated inventory. [Pokémon TCG Pocket wishlist](https://app-ptcgp.pokemon-support.com/hc/en-us/articles/49195793034265-How-do-I-add-a-card-to-my-Wishlist)

## The deal screen on a phone

1. **Open from anywhere.** A listing, owned card, inbox row or notification should restore the same negotiation. Keep the sport, original listing and both traders visible. An alert for an old offer should open its history and show its current state.
2. **See both sides before acting.** Put **You give** and **You receive** together. Show the card face, player, rarity and serial, credits due, who pays the fee and the final balance effect. For an outright purchase, keep the existing short review and confirmation. Negotiation should be optional.
3. **Know whose turn it is.** On receiving a price suggestion, show **Offer at this price**, **Counter** and **Decline**. The first action prepares a private seller quote using the suggested amount. The buyer still confirms the payment. For an executable swap, show **Review swap**, **Counter** and **Decline**. A sender sees **Waiting for Barry** and **Withdraw**.
4. **Negotiate without starting again.** Prefill a counter with the last terms. Highlight only the card or credit amount that changed. Add the new version to the same timeline and let both players see who changed it. Each version has exactly one person who can accept it.
5. **Keep chat attached.** Put short messages and offer events on the same timeline. Tapping “I can do 800” in chat must never move credits. Only a structured confirmation can settle a deal. Preserve reporting, blocking and rate limits. Opening a counter from a phone notification should take the player straight to those terms.
6. **Close with a useful receipt.** Show completion, decline, withdrawal, expiry or sale to another buyer in plain language. A completed deal should link to the acquired card and wallet receipt. If an offer becomes unavailable during review, explain what changed and leave both collections and balances intact.

## Release order

| Order | Deliverable | How to tell it works |
| --- | --- | --- |
| 1 | One **Deals** destination with **Your turn**, **Waiting** and **History**. Bring existing price conversations and swap offers into it. Add precise status, counterparty, card copy, fee, expiry and a direct link or receipt. Include server-side pagination. | From the phone alert or Market, either player reaches the same actionable offer. A price suggestion never disappears into an apparently empty swap inbox. Existing settlement APIs handle every confirmation. |
| 2 | Direct replies to price suggestions, revision-linked counters, and private chat attached to the exact swap or price deal. Start with two participants per deal. Keep conversation history private when linking existing records. | The seller can match 800 with one tap, the buyer sees exactly 800, and a counter invalidates the previous acceptance. A blocked party cannot continue messaging or see another buyer's negotiation. |
| 3 | Wishlist matches, duplicate-copy filters and inventory search in the commercial swap picker. Let players switch the requested card as well as the offered card when constructing an eligible counter. | A collector with hundreds of cards can propose an eligible exchange without paging through the whole collection. Scarcity, ownership and trading-period rules are enforced again at acceptance. |

Start with one-for-one swaps and the existing credit-purchase flow. A mixed card-plus-credits offer or multi-card bundle needs its own atomic settlement, fee and cancellation design before it appears as a commercial option. The separate private-beta offer composer is not evidence that those terms are available in the commercial Market.

## Two-player acceptance for a redesign

- The seller gets 950 credits from a 1,000-credit sale under the current 5% commercial fee. The review shows the buyer's full debit. A double tap or an interrupted response must produce one purchase and one receipt.
- A buyer suggests 800 and the seller counters at 850. Both players see **850** as the current terms, the earlier suggestion in history and no balance change until the buyer confirms.
- Alice offers card A for Barry's card B. Barry counters, declines or lets the offer expire. Only the latest open revision is actionable. Neither a decline nor a chat message transfers a card.
- Another member buys the listed card before acceptance, a player lists or reserves a copy, or the trade period closes. Show a clear reason and recheck eligibility on the server.
- Open a stale notification, change sport, close the app and reopen the deal. The correct participants, copy and current terms must survive. A third member must never see its private messages.

Measure success with **time to find a received offer**, **suggestions that receive a decision**, and **accepted deals that produce one receipt**. Separate ordinary declines and expiries from delivery failures, stale terms and failed settlement.

## Implementation reviewed

On 8 December 2026, the commercial walkthrough ran against a disposable local PostgreSQL database with two synthetic traders in 390 px and 1,440 px browser views. The seller repriced a listing, the buyer reviewed and paid 1,200 credits, and both could find the receipt. A separate buyer suggested 800 credits, the seller confirmed the private price, and the buyer's balance dropped by exactly 800 after final confirmation. The exchange flow covered a paid swap and a free Core swap during an open period. Database checks also exercised counters, declines, cancellation, competing purchases and replay of a completed request. The offer notification check simulated the service worker opening the correct private thread. Physical-device push delivery and customer completion rates were outside this local test.

The commercial flow is in [Market](../src/components/credit-marketplace.tsx), [listing and purchase controls](../src/components/market-listing-dialog.tsx), [swap picker](../src/components/market-swap-offer.tsx), [listing conversations](../src/components/market-conversations.tsx), [conversation rules](../src/server/market-conversation.ts), [Market queries](../src/server/commercial-market-view.ts) and the [commercial ledger](../src/server/commercial-market-ledger.ts). The [two-member browser walkthrough](../scripts/commercial-market-browser.ts) and [database acceptance cases](../tests/database/commercial-marketplace.test.ts) exercise the current implementation.
