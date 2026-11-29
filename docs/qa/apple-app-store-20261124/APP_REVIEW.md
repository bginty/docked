# Docked for iPhone · Australian submission

The English (Australia) listing fields in `listing.en-AU.json` cover the current card, team, trading and chat experience. Use the App Store Connect record for the approved Apple team. Set availability to Australia and download price to Free. The suggested categories are Games → Sports and Sports. The privacy page identifies Ginty United Investments Pty Ltd as operator. The support URL opens Docked’s public site, which publishes support@docked.com.au. Confirm both URLs are accessible without a session when submitting.

## Credit products

Create four **consumable** in-app purchases for the iPhone wallet. Use the exact case-sensitive Apple identifiers configured in the shipping native client and server allowlist. The names and descriptions below can be pasted into the English (Australia) localisation. Set Australian prices and check the actual App Store price sheet before submission.

| Apple product ID | Display name | Description | Australian customer price |
| --- | --- | --- | --- |
| `au.com.docked.credits700.v1` | 700 Docked Credits | Add 700 credits to your Docked wallet. | A$7.00 |
| `au.com.docked.credits1900.v1` | 1,900 Docked Credits | Add 1,900 credits to your Docked wallet. | A$19.00 |
| `au.com.docked.credits4900.v1` | 4,900 Docked Credits | Add 4,900 credits to your Docked wallet. | A$49.00 |
| `au.com.docked.credits9900.v1` | 9,900 Docked Credits | Add 9,900 credits to your Docked wallet. | A$99.00 |

The Account Holder completes any outstanding Paid Apps Agreement, tax and banking steps in App Store Connect. Submit the consumables with the first iOS version once Apple sandbox fulfilment, replay handling and refunds are verified. Attach a screenshot of each buying surface for review. The credit purchases themselves grant fixed amounts. Randomisation occurs at the separate pack purchase. [Apple's in-app purchase workflow](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/overview-for-configuring-in-app-purchases/) · [First in-app purchase submission](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase)

## Notes for Review

The following copy is for the private App Review notes. Use it after walking the exact iPhone build with the review account. Supply the account and password in Apple's dedicated sign-in fields. Add reviewer contact name and a reachable phone number privately.

> Docked is a collectible fantasy sports app for eligible Australian adults. Sign in with the member account supplied in the review fields. Its email and Australian mobile are already verified.
>
> Open Cards to see the collection. Open a card to see its rarity and edition serial. In Play, choose a sport, tap a position, assign an eligible owned card and save the team. In Lounge, select a channel, tap a message and open its report or block action.
>
> In Cards → Packs select an offer to see the credit price, card count and rarity probabilities before confirming. Standard and Premium packs each come in one-, three- and nine-card sizes. A Premium slot is Ultra Rare or better. Player and rarity are random within the disclosed rules. The app offers four optional consumable Docked Credit purchases. Opening a purchased pack reveals the cards allocated to the member.
>
> Market lets eligible members use Docked Credits to buy a particular issued card from another member at a posted price. The seller pays a 5% commission capped at 2,000 credits. Members can also propose a one-for-one exchange of eligible copies. Both sides can review the applicable charges. The purchase of a credit top-up, opening of a pack and transfer of an existing card are separate actions.
>
> Account deletion is available through the account controls. The public privacy and purchases notices are available at https://docked.com.au/privacy and https://docked.com.au/refund-policy. Customer support is available at support@docked.com.au.

Before submitting, add the **actual** review-account inventory and steps for Apple sandbox checkout on this build. Confirm how the marketplace eligibility checks apply to Apple purchases. If weekly prizes, referral rewards, redemption or withdrawals are reachable in the candidate, describe their actual status and conditions to the reviewer and reconcile the corresponding disclosures first. Keep the review account separate from customers and Owners. Limit any synthetic transactions or assets to an isolated review environment and identify that environment in the notes. Check that Apple can reach the backend and use the account without a live operator or access to anyone’s MFA.

## Screenshots, classification and privacy

- Capture the submitted iOS UI with fictional account information. Suggested sequence is a limited card reveal, My Cards, the Play Field with a filled position, a Marketplace listing and a Lounge card share. Use card artwork Docked is authorised to display. Apple's current specification requires an iPhone Dynamic Island medium-display screenshot and a 13-inch iPad screenshot if the app supports iPadOS. Match the device family declared by the actual archive. [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
- Declare purchasable randomised packs, user-generated content and messaging. Complete the other descriptors against features accessible in the submitted build. Apply the minimum-age override if the calculated rating is below Docked's contractual age of 18. An Android rating is insufficient evidence for Apple’s questionnaire. [Apple age-rating instructions](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating)
- Review the iOS binary, hosted service and vendors before submitting privacy answers. The established service processes account identifiers, email, phone, eligibility, purchase history, gameplay, support contacts and optional chat content. Reconcile optional analytics, diagnostics, identifiers, linkage, retention and all SDKs with actual iOS behaviour. The existing privacy and refund notices describe Google checkout. Add accurate Apple checkout, refund/support and data handling wording before enabling iOS credit sales. [Apple privacy disclosures](https://developer.apple.com/app-store/app-privacy-details/) · [Docked privacy notice](https://docked.com.au/privacy)
- Check pack disclosures against the active commercial catalogue. The server's reference schedule is Standard per slot (Rare 85%, Elite 12%, Ultra Rare 2.5%, Legendary 0.49%, Icon 0.01%) and Premium per slot (Ultra Rare 90%, Legendary 9.9%, Icon 0.1%). The customer-facing surface should show the current schedule and any guarantee before purchase. [Docked purchases notice](https://docked.com.au/refund-policy) · [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/)

## Submission evidence still required

Record the Apple team and app record, signed archive and build number, Apple product IDs and AUD storefront readback, working ordinary reviewer access, a real iOS device check, Apple sandbox purchase/refund results, approved privacy and rating answers, actual screenshots and Apple's submission status. This packet records draft copy and submission steps. It contains no review credentials, customer data, completed external actions or claim of App Review approval.

The publication copy for iPhone credit purchases, refund requests and account-linked transaction data is in [Customer notices](CUSTOMER_NOTICES.md). Use the [Privacy and age-rating worksheet](PRIVACY_AND_RATING.md) alongside the final iOS archive when completing App Store Connect.
