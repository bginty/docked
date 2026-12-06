# Signed-in account acceptance

The customer app was exercised through its normal sign-in, Profile, Help & Support, Account settings and account deletion URLs. The production-compiled local application used the unchanged Supabase session checks, a disposable GoTrue service and PostgreSQL with the repository’s schema. Both browser runs used Alex Settings, a synthetic, verified member with an empty collection and wallet.

## Verified customer journeys

- Signing in returned the member to Profile. The username, handle, available credit balance and collection record loaded. Profile exposed Add Credits, transaction history, My Collection, security, notification preferences, privacy, Help & Support and Log out.
- Help & Support exposed the support email, transaction history, the email-based refund page, Google Play refunds and App Store refunds. Both browsers used Copy email address and followed the refund email link to its compose page. The external mail and store destinations were inspected without launching them.
- Account settings exposed MFA, notifications, privacy, data export, Log out all devices and Delete account. Both browsers opened the existing MFA setup screen and dismissed the all-device logout confirmation. The real account export returned HTTP 200 with an attachment and the test member’s ID. The export contents were discarded.
- Delete account opened the dedicated confirmation with the consequences of deletion, links to retention, the public deletion page, data export, a required DELETE field and a submit button. Entering a partial word and using Back preserved the account. The confirmation was empty when reopened. The public deletion information linked back to the same confirmation screen.
- The original responses for Help, Refund help and Delete account each contained two nested main landmarks. Candidate 644212f9 has one main landmark on each page and retains the root skip-link destination.

## Normal-route evidence

| Browser | Profile | Help & Support | Account settings | Deletion confirmation | Run |
| --- | --- | --- | --- | --- | --- |
| Edge, 1280 × 850 | [Profile](edge-1280-profile.png) | [Help](edge-1280-help.png) | [Settings](edge-1280-settings.png) | [Confirmation](edge-1280-delete.png) | [Checks](edge-1280.json) |
| WebKit, 375 × 667 | [Profile](webkit-375-profile.png) · [Settings links](webkit-375-profile-settings.png) | [Help](webkit-375-help.png) · [Refunds](webkit-375-help-refunds.png) | [Settings](webkit-375-settings.png) | [Confirmation](webkit-375-delete.png) · [Form](webkit-375-delete-confirmation.png) | [Checks](webkit-375.json) |

The WebKit run uses iPhone SE viewport and touch emulation on Windows. Navigation timings in the browser receipts include browser automation and local machine load. Each capture was checked for horizontal overflow. Both engines followed the application’s real links and used the real local login and account APIs. No browser responses were mocked. Test guardrails restricted browser requests to loopback and recorded zero deletion submissions. No account was deleted and no support email was sent. WebKit logged a background refund-policy prefetch error during the signed-in run. A separate iPhone-size click from Help to the policy rendered Purchases and refunds, showed Google Play guidance, and returned HTTP 200 for the document and all three observed page-data requests. [Policy follow-up](refund-policy-webkit.json)

The original browser journeys and DOM measurements are in [baseline-runs.json](baseline-runs.json) and [baseline-landmarks.json](baseline-landmarks.json). A temporary one-day free gameplay policy and the three existing public sports allowed the test member to read the same Profile data that customers see. The database, users, consent and commercial account were synthetic and locally isolated. Commercial sales, issuance and transfers remained off. [Fixture settings](isolated-gameplay-fixture.json)
