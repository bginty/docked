# Finite referral campaigns

Local follow-up to `40c63fcef6cdbd2c892051203b3b7ba211d836a3`. No campaign or member entitlement is created by installation. No hosted deployment, publication, filing or activation is recorded here.

## Candidate

The additive migration `20261124140000_finite_referral_campaigns.sql` requires the referral master switch to be off. Each future campaign needs an immutable rules version, a published first-party rules path, an opening time, a closing time, eligible AU states and a maximum number of successful qualifications. Periods cannot overlap. The signup form discloses conditions and carries the published version into account creation. Both verified parties must meet the existing regional and account policies. Staff accounts cannot participate in a new campaign.

Signup records interest. Each successful qualification locks its campaign and records a unique entitlement, draw and capacity use together. The first qualifying database transaction to secure the remaining place earns it. Late verification after closing earns nothing. Closed entries hide invite links, while eligible members can still collect earned prizes through Profile. The existing emergency switch blocks both new entries and redemption, and preserves stored results. Previously bound signups keep the original odds. Daily Core and paid pack rules are independent.

## Isolated verification

- On stock PostgreSQL 17.10 the isolated ledger harness exercised five concurrent applications for the final place, duplicate callbacks, staff and region exclusions, pre-opening and late qualification, versioned attribution, frozen terms and post-close Standard pack redemption. Emergency suspension and subsequent recovery preserved the earned result.
- Two mobile-width Edge/Playwright cases passed. They covered open entries and closed entries with an outstanding prize, including a lost response, retry and the saved pack link.
- Project-wide TypeScript and the targeted ESLint checks for all changed application and test files passed with the candidate's matching dependencies. This evidence used synthetic accounts and issued no Production prizes.

## Decision before a live campaign

Choose the eligible locations, final dates and limit. Publish the corresponding dated rules, including the promoter, qualifying order, pack values and odds, staff exclusions, winner notification and unclaimed-prize process. Complete any filing applicable to the selected locations. Provide delivery and support arrangements for outstanding prizes and verify the published rules URL and Production regional eligibility. An empty campaigns table keeps signups closed to referrals even if the application exposes the feature. Keep the application and database master switches available for emergency suspension. Normal closing uses the date or cap.
