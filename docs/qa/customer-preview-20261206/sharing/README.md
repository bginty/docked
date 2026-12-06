# Locker Room sharing in the isolated customer preview

The test member owned one synthetic Sydney MID Isaac Heeney card, an Icon edition with serial 1 of 1. The player and guernsey came from the DOCKED roster and artwork already in the customer branch. The edition and ownership were created specifically for this run. The customer's actual edition is unknown.

## Signed-in posting on the corrected build

The DOCKED Android app and Android Chrome each issued one explicit card post on `3fffe6d1`. The app and the browser exercised separate member sessions. The two outgoing requests returned HTTP 200 and each added one matching row in its chosen room. Both viewers displayed the issued Heeney copy, Sydney guernsey, Icon rarity and serial 1/1. Neither journey recorded a page error.

- In the app, the cardholder opened My Cards, chose Heeney and selected Share to Locker Room. Android Home backgrounded the app. Returning to the same process restored the original lounge picker and card. Revoking the local session then required the owner to sign in again. Continue sharing your card reopened the draft, and choosing Footy followed by Post card shared it. There were zero sends before the explicit post. [Picker after Android Home](native-release/01-picker-after-android-home.png) · [Continue after sign-in](native-release/02-continue-after-sign-in.png) · [Recovered draft](native-release/03-recovered-draft.png) · [New Footy post](native-release/04-posted-after-sign-in.png) · [Native acceptance record](native-release/verification.json)
- In Android Chrome, the signed-in cardholder selected the same issued copy from My Cards, chose Main, tapped Post card and opened the newly persisted message. The card’s matching request and message IDs identified it separately from prior test posts. [Draft](android-chrome-release/01-main-draft.png) · [New Main post](android-chrome-release/02-posted.png) · [Opened card](android-chrome-release/03-full-card.png) · [Android Chrome acceptance record](android-chrome-release/verification.json)

## Shared card layout on the corrected build

At a viewport width of 360 CSS pixels, the original Android WebView placed Sydney and the serial on intersecting text lines. The overlap measured 8.02 pixels horizontally and 7.88 vertically. Commit `3fffe6d1` gives those labels their own rows. The same Heeney card was read from the persisted Main conversation on each client. The tests waited for fonts and layout, compared text ranges and verified the SHA-256 hash of the stylesheet served by the compiled Next app.

| Client | First name and surname vertical intersection, before → after | Team and serial vertical intersection, before → after | Corrected artwork |
| --- | --- | --- | --- |
| DOCKED Android WebView | 0.73 px → 0 | 7.88 px → 0 | [Thumbnail](thumbnail-layout/native-card.png) · [Conversation](thumbnail-layout/native-room.png) · [Measurements](thumbnail-layout/native.json) |
| Android Chrome | 0.73 px → 0 | 3.83 px → 0 | [Thumbnail](thumbnail-layout/chrome-card.png) · [Conversation](thumbnail-layout/chrome-room.png) · [Measurements](thumbnail-layout/chrome.json) |
| Microsoft Edge mobile viewport | 1.74 px → 0 | 3.54 px → 0 | [Thumbnail](thumbnail-layout/edge-card.png) · [Conversation](thumbnail-layout/edge-room.png) · [Measurements](thumbnail-layout/edge.json) |

Chrome and Edge had horizontal separation between the team and serial before the change. On the corrected build, the jersey cleared the first-name box by 1.42–5.46 pixels across these clients. The serial retained at least 10.03 pixels of lower-frame clearance. [Original Android WebView before correction](native-final/04-posted.png)

## Mobile-width browser

Microsoft Edge ran at 390 × 844 against a production-compiled Next app from `ad0024c7`. Both accounts signed in through the public app form. The app served the real collection, lounge directory, messages and posting routes. The test used no request interception.

| Evidence | What appears on screen |
| --- | --- |
| [My Cards](01-my-cards.png) | The synthetic owner's Icon Heeney collectible. |
| [Share](02-share.png) | The in-app share action and the separate external share option. |
| [Select Lounge](03-lounges.png) | Main Lounge and Footy are eligible for an AFL card. |
| [Return after sign-in](04-continue-after-sign-in.png) | The same owner can resume or discard an unposted card. |
| [Footy draft](05-ready-to-post.png) | The selected DOCKED card and the explicit Post card button. |
| [Posted in Footy](06-footy-post.png) | The Icon card in its conversation. |

Revoking the session through the app's local logout handler required the owner to sign in again. Posting took one deliberate tap after signing back in, choosing Footy and accepting its first-visit guidelines. One HTTP 200 send created one message. A direct database read matched the message's copy ID and author to the issued card and its owner. The message carried no uploaded file or text. Sydney's horizontal guernsey artwork rendered with no unverified player number. The message survived reload, the draft cleared, and the second account could not resume the owner's later unposted draft. The document width matched the viewport. [Recorded requests and assertions](verification.json)

## Test environment

The isolated local stack used fresh credentials, a new PostgreSQL volume, GoTrue, Kong, Realtime and the normal restricted app roles. The 203 customer-branch migrations and seven historical prerequisites established the disposable database. The members had verified synthetic email and phone records and current local terms and privacy consent. The build used the existing application security headers. The local restricted role had SELECT permission on the session and identity columns used by the application for these two test members. The two RLS rules implementing this access existed only in the disposable database.

The tests exercised customer code without a production deployment, external messages or transactions. The player card exists only in the disposable inventory. Results from these account and device combinations do not establish the customer's original device, cached build or exact tap sequence.

## Independent member on the final candidate

A second signed-in member opened Footy on `644212f9`, accepted its first-visit guidelines, and saw the persisted card in the conversation. The embedded card and full-size viewer both displayed the Sydney Icon. A database read verified the copy belonged to its original author. No send request came from the viewing account.

The screenshot taken just after the baseline post still shows “Connecting to live messages…”. After the disposable Realtime gateway was configured with its tenant hostname, the ordinary app event stream returned HTTP 200 and emitted its ready event. On the final candidate, the reader's connection indicator cleared within about 1.1 seconds of the status check.

[Footy from the second account](07-second-member-footy.png) · [Opened card](08-open-shared-card.png) · [Reader verification](viewer-verification.json)

## First Android WebView attempts

The final candidate also ran inside the DOCKED debug APK on a dedicated Android API 36 emulator. With the device online, the signed-in My Cards route returned one owned Sydney Icon Heeney, serial 1/1. The session, wallet, sport access and collection requests returned HTTP 200. The screen capture shows the collection during loading. The card identity and edition were read from the rendered WebView once it finished loading.

The emulator exited before the first share tap completed. The WebView also reported a `fromNative` JavaScript error during this run. Its relationship to the emulator exit is undetermined. No matching Main Lounge post existed afterward. The subsequent hardware-rendered emulator run below verified native sharing, background and return, and same-WebView sign-in recovery. [Device capture](android-collection-loading.png) · [Native run and exact loopback mappings](android-partial.json)

## Browser background and return

On the final candidate, the cardholder selected Footy and left a card ready to post in a 390-pixel-wide Edge tab. Bringing a second tab forward hid the original. Chromium then froze and reactivated the hidden tab. Returning to the first tab made it visible again. All four lifecycle events were browser-generated and trusted. The tab remained frozen for approximately 2.25 seconds.

The same card stayed selected. There were zero send requests before the return. One explicit Post card tap returned HTTP 200 and added one matching Icon message in Footy. The database row matched the selected copy and its owner. The new message rendered Sydney artwork and remained visible after reload. Both event streams returned HTTP 200.

[Before switching tabs](lifecycle/01-before-background.png) · [After foregrounding](lifecycle/02-after-foreground.png) · [Posted after return](lifecycle/03-posted-after-return.png) · [Lifecycle and database evidence](lifecycle/verification.json)

## Android Chrome

The actual Android Chrome browser on API 36 opened an existing Footy post and its Isaac Heeney viewer. From My Cards, the owner selected the Sydney Icon, opened Share, selected Main and reached the explicit Post card control. Chrome used a 360 × 630 CSS-pixel viewport.

Android Home brought the Nexus launcher forward. The original Chrome task (9) was absent when Chrome returned. The standard launcher started a new Chrome task (13), and the debugging browser reattached with a single blank tab. The authenticated session persisted. The pending card was absent in the new tab, and the owner reselected it from My Cards. The test confirmed that Main still contained zero messages for this copy before tapping Post card.

One HTTP 200 send created one Main message with the selected copy, its actual owner, serial 1/1 and the approved Sydney guernsey artwork. The owner opened that message’s full card viewer. The final raw device screenshot shows the card in Main. The guest’s Digital Wellbeing dialog obscured earlier device screenshots. A later read-only visit captured the full viewer through the Android Chrome compositor. [Main Lounge on Android Chrome](android-chrome/04-posted.png) · [Opened Icon card](android-chrome/07-full-card-browser-capture.png) · [Android Chrome results](android-chrome/verification.json)

## Verified Android WebView journeys

The hardware-rendered Android API 36 emulator ran the DOCKED debug APK against `644212f9`. Both tests used the actual Capacitor WebView, its native Android platform bridge, the signed-in member and PostgreSQL. Each run used one deliberate Post card action and created one matching message. The app retained the same 360 CSS-pixel width as the document.

- **Android Home and return.** From My Cards, the owner selected Heeney, opened Share, chose Main and left a card ready to post. Android Home switched to the Nexus launcher. Reopening DOCKED returned to the same app process, room, owned card and actionable draft. The owner posted once, saw the card in Main and opened its full-size viewer. [Share options](native-final/01-share.png) · [Eligible lounges](native-final/02-lounges.png) · [Main draft](native-final/03-draft.png) · [Posted card](native-final/04-posted.png) · [Full viewer](native-final/05-viewer.png) · [Native results](native-final/verification.json)
- **Session loss and sign-in.** With a fresh share draft, the test revoked the current local session through the app logout handler. Opening the card destination required a new sign-in. The same owner returned to the lounge directory, chose Continue sharing your card and selected Footy. No automatic send occurred. One explicit post added one message whose owner, copy, serial and approved Sydney artwork matched the card. [Continue after signing in](native-reauth/01-continue-after-sign-in.png) · [Recovered Footy draft](native-reauth/02-recovered-draft.png) · [Posted in Footy](native-reauth/03-posted-after-sign-in.png) · [Reauthentication results](native-reauth/verification.json)

The native screenshots above are from the WebView compositor. They show a thumbnail layout issue in the tested build. After fonts and layout settled, the Sydney and serial text ranges overlapped by 8.02 × 7.88 CSS pixels. The full-size viewer showed the card clearly.
