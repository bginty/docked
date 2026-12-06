# Customer credit wallet

The balance in the app header opens the account wallet. Add Credits appears immediately below the balance, with each available package showing its price and credit amount together. Profile can link directly to `/fantasy/test-wallet#add-credits` and `/fantasy/test-wallet#credit-history`.

Google Play checks the current server-authorised product and the native price again when the customer selects an amount. Its confirmation sheet is the payment step. The wallet shows progress while opening checkout and verifying the receipt. A pending or unverified result keeps the purchase buttons paused and leaves Check purchases available. Verified settlement refreshes the wallet and account header. Browser users get links to the existing Android and iPhone store listings.

The normal wallet visit and settlement refresh each use one wallet-and-activity request. Previously each needed a balance request and a second pack-shop request. The new projection reads the member balance and the latest 50 credit journal entries from one read-only snapshot. The ordinary wallet skips the stock query, pack-history query and construction of 18 pack quotes. A link for a specific pack can still load its quote. The member, provider, receipt and spending controls continue to run on the server.

Purchase buttons and pack top-up guidance show a dollar sign and the store’s amount. “Prices in AUD” identifies the currency once above the options. The purchase check still compares the original store price and currency. Google Play and the App Store control their own confirmation sheets.

The screenshots use the actual wallet and app shell with a synthetic Google Play bridge, a 375-credit fixture balance and Australian prices. Mobile viewports are 320 and 390 pixels wide. The desktop viewport is 1280 pixels wide. [Four approved amounts](screenshots/after/wallet-390.png) · [Five amounts in the isolated test](screenshots/after/wallet-250-fixture-390.png) · [Six amounts with the $500 offer](screenshots/after/wallet-500-fixture-390.png)

The browser regression suite covers repeated taps, pending and verified receipts, credit history, selection of an insufficient-balance pack, and browser-only access. The proposed $250 and $500 packages require Google configuration and a license-test purchase of each. See [Google Play product preparation](google-play-250.md).
