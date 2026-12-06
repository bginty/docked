# Wallet and Android preview acceptance

The customer branch served the app locally. A disposable member signed in to the isolated database. The payment tests used synthetic receipts or a disabled checkout.

## Evidence

| Check | Result |
| --- | --- |
| Signed-in mobile-width Edge | The card-holder signed in through the normal form, opened Profile, selected Add Credits and reached `/fantasy/test-wallet#add-credits`. The wallet read returned HTTP 200, showed zero credits and had an empty transaction history. The 390px document had no horizontal overflow. The web channel displayed the authorised store links. [Baseline HTTP results](signed-in-web-wallet.json) · [Final HTTP results](signed-in-web-wallet-final.json) · [Final screenshot](signed-in-web-wallet-final.png) |
| Four, five and six store offers in the isolated browser harness | The customer wallet rendered the number of offers allowed by its synthetic server catalogue. The native mock advertised all six each time. The ordinary four omitted both higher tiers, the five added $250 and the six added $500. Two rapid taps made one launch. Credits appeared after simulated confirmation and receipt verification. A 375-credit balance became 10,275, 25,375 and 50,375 in the three independent runs. [Results](edge-simulated-catalogues.json) · [Four offers](edge-simulated-4-offers.png) · [Six offers](edge-simulated-6-offers.png) |
| Ordinary Android commercial build | Gradle completed `:app:dexBuilderStoreCommercialCandidate` offline with its ordinary properties. Inspection of the compiled billing plugin and BuildConfig in JVM classes and Android DEX found exactly the four IDs for 700, 1,900, 4,900 and 9,900 credits. The variant was never signed or installed. [Compiled artifact hashes and IDs](ordinary-android-billing-dex.json) |
| Server and ledger | Forty focused payment checks passed. Independent receipt tests against disposable PostgreSQL settled concurrent receipts once, reconciled both larger tiers after retirement and reversed each refund once. [Server and database results](../server-checks.json) |
| Native local Android package | The installed debug APK restricts its WebView to the loopback app and has empty commercial and test-product lists. Its native Java sources matched the customer checkout. The package includes the offline page, index and CSS and has mixed content disabled. [APK checks and hash](installed-apk.json) |
| Signed-in Android wallet and system Home | A real Android 16 WebView opened the wallet with the existing member session. It showed zero spendable credits, an empty history and a message that Google Play purchases were unavailable. The native billing bridge returned `enabled=false` with an empty product list. Android reported its launcher after Home. Returning to DOCKED restored the wallet and balance, with zero store mutations. The 360px document fit its viewport. [Native wallet and lifecycle results](device-wallet.json) · [WebView screenshot](signed-in-wallet.png) |
| Android Chrome session | The member signed in through the normal form on Android Chrome 133. The device subsequently displayed the existing Footy card and posted an owned card to the Main Lounge. [Login checkpoints](android-chrome-progress.json) · [Android Chrome sharing verification](../sharing/android-chrome/verification.json) |

The baseline and final signed-in Edge screenshots were byte-identical. The Profile tap to visible balance took 12,119 ms in one baseline observation and 10,504 ms in one final observation on the shared acceptance machine. The native emulator, builds and other test processes also used that machine. These individual timings do not establish a production performance change.

Two supervised SwiftShader runs ended with Windows status `0xC0000005`. The successful native wallet and Android Chrome runs used the emulator's host renderer on an AMD Radeon Vega 8. The isolated app was reached through Android loopback on port 3000, forwarded to the final customer build on port 3464. IPv4 and IPv6 firewall rules blocked external traffic from the guest. [Emulator diagnostics](emulator-recovery.json)

A genuine Play storefront and a provider-backed purchase require an authorised license tester, configured AU products and a supported Play test environment. The emulator ran the Google APIs image without a Play account. The two proposed purchase amounts remain gated by their exact server approval, product row and compatible native catalogue.

## Repeating the billing checks

On the customer checkout with development dependencies installed, run `npx playwright test tests/browser/credit-wallet.test.ts` for the wallet and bridge fixture. The fixture supplies four, five or six approved products independently of the native product list. The Play catalogue, server verifier and ledger require separate checks.

With the Android SDK and cached Gradle dependencies available, run `.\gradlew.bat --offline :app:dexBuilderStoreCommercialCandidate` from the synced, isolated Android project to compile the regular default. The two larger SKUs require an explicit candidate configuration. [Build and approval procedure](../../../customer-app/google-play-250.md)
