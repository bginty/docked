# App Store Connect evidence worksheet

Use the actual iOS archive and hosted configuration to complete the Apple forms. The Apple listing’s public privacy URL is `https://docked.com.au/privacy?store=apple`, which includes iPhone purchase processing. Check this deployed URL before submission. [Apple privacy data types and purposes](https://developer.apple.com/app-store/app-privacy-details/)

| Apple data type | Evidence and proposed purpose | Linked to a member |
| --- | --- | --- |
| Email address and phone number | Account registration, verification and account recovery. Select App Functionality. | Yes |
| User ID | Docked account UUID, public username and App Store account token used for authentication, purchase matching, chat and moderation. Select App Functionality. | Yes |
| Purchases | The store product and transaction reference, verified value and status, and related credit adjustments support fulfilment, reconciliation and refunds. Select App Functionality. | Yes |
| Gameplay Content | Owned cards, saved teams, pack openings and marketplace history support the member’s collection and team. Select App Functionality. | Yes |
| Emails or Text Messages | Members can send persistent Lounge messages and replies, with usernames and timestamps. Select App Functionality for chat and moderation. | Yes |
| Customer Support | Member support requests and reports retained for investigation. Select App Functionality. | Yes for account-bound reports |
| Photos or Videos | The installed binary includes a camera/photo picker. Check whether the legacy social composer and its authenticated upload are reachable from this release. If enabled, declare uploaded photos and their actual purpose and linkage. Locker Room card shares use Docked card artwork. | Verify the reachable upload configuration |
| Other Data | Self-declared age eligibility and region used for eligibility. Check whether the exact registration fields map to additional Apple data types, including Coarse Location if collected as location data. | Yes |

Inspect the signed archive’s SDK privacy report, hosted webview/network traffic, error reporting and vendor retention. Resolve diagnostics, product interaction, device IDs, any push-token handling, IP-address use, any other user content and data sent to third-party partners before completing the form. Assess the purposes of analytics and personalisation independently from app functionality. Select tracking only where Apple’s cross-company advertising or data-broker definition applies. The Android disclosure does not establish the final iOS answers. Apple processes the customer’s checkout payment method directly. Verify whether any other iOS-accessible path collects bank or financial information before answering that field.

## Age rating and features

| Prompt | Draft answer and evidence |
| --- | --- |
| Loot boxes | Yes. Customers can use purchased credits for packs containing randomised cards. Record the odds and guarantees visible before pack purchase. |
| User-generated content | Yes. Eligible signed-in members post Lounge text, replies and genuine card shares. |
| Messaging and chat | Yes. Members communicate in shared channels and can report or block from a message. |
| Social media | Assess the current form’s definition against the Lounge, member posts, reactions and member interactions. Describe those capabilities in review notes. |
| Contests | Check which standings, rankings and prize schedules a member can actually enter in the submitted configuration. Use Apple's frequency definition for the available features. |
| Gambling or simulated gambling | Describe paid randomised packs, closed-loop member trading and the status of any cash, staking or paid competition surface to App Review. Verify what is reachable in the signed build before selecting these separate descriptors. |
| Age assurance and minimum age | Account registration requires adult attestation. Answer any assurance mechanism question against Apple’s precise definition, including whether independent verification exists. Set the higher minimum-age override to match Docked’s 18+ terms where required. |
| Other descriptors | Inspect accessible links, display of community posts, content controls, advertising and the release binary before locking remaining answers. |

Apple lists purchasable loot boxes in its Australian regional rating guidance. Use Apple’s resulting rating and the age override, then record the Australian storefront result. Publish the approved notices and verify the iPhone surfaces show current odds, a way to report or block, customer support and the in-app account deletion entry. [Apple age-rating definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/) · [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

## Other App Store declarations

- **Accessibility:** Leave unverified iPhone accessibility labels unclaimed. To declare a feature, check the final iPhone build against Apple’s evaluation criteria across sign-in, collections, lineup building, the purchase sheet and chat. Apple permits a device’s accessibility information to be left unspecified. [Accessibility Nutrition Labels](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels/)
- **Trader status:** Set this app’s storefront availability to Australia. Apple still asks for a team-level EU trader declaration even if the app is distributed outside the EU. The Account Holder or Admin should use the team’s actual distribution and business facts when answering, particularly if another title is offered in the EU. [Apple’s trader status instructions](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/)
- **Content rights:** The app presents sports names and data, card illustrations and member posts. Tie the content-rights answer and review screenshots to Docked’s documented Australian material permissions. Confirm that the recorded scope covers this iOS storefront, rather than implying league or player endorsement. [Apple’s Content Rights field](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/)
