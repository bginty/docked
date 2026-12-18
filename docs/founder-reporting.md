# Dynasty Deck owner reporting

This release extends the existing owner operations route. The original staff workspace, customer view, award packs, announcements and score refresh remain available. All dates use Sydney calendar days inclusive. Today is partial. A previous period is the same number of preceding days, except a full previous calendar month compares with its preceding month. No all-time comparison is generated.

## Data boundary

- The operations page and every report action require an authenticated owner at AAL2. The database also enforces the active session, role and MFA through private.public_owner_actor. The reporting functions use a fixed search path. No endpoint returns source rows. Member ordinals in the private snapshot have no profile mapping in the browser.
- All four new private tables deny direct access to the app, anonymous, authenticated and service API roles. The scheduled report is delivered to the requesting owner’s private inbox, never a customer push destination. Daily delivery starts after 06:00 Sydney, weekly on Mondays, monthly on the first. No subscription is created automatically. The saved comparison is immutable. Opening it recomputes the detailed report and monthly goals with the latest corrections.
- The small private snapshot is refreshed on demand with a ten-minute TTL, a Sydney day boundary and an advisory lock. Scheduled work evicts stale data. Measure growth in rows, latency and cache bytes. Move per-day membership and ledger aggregations to incremental, reconciled summaries before the read budget of 4.5 seconds is approached.
- Owner entries are append-only with request, actor, time and sequence. Expense corrections supersede prior schedules. Update a recurring amount prospectively by ending the existing schedule and starting another. Gross spend does not establish payment. Month-end occurrences are clamped to the last calendar day.
- Founder reporting never issues, prices or settles a credit, card, pack, prize or payment. No changes to competition rules, registration availability or consent defaults. Do not count this report as a general ledger or a tax return.

## Source map and history

|Area|Authoritative records and exclusions|
|---|---|
|Population|public.profiles and auth.users with launch transition identity checks, verified phone claims and CRM email ownership flags. Staff roles, known preview/test identities, deleted and retired/system records are excluded. Historical commercial profiles disabled later remain in lifetime totals. Eligibility for active share excludes disabled members. No anonymous installer or abandoned registration denominator exists.|
|Engagement|Distinct Sydney days from pack opened_at, posted charge, successful market-request actions, sent price messages and authored lounge or direct messages. No content, presence polling, token refresh, automated grants or team carry. Team saves and successful password logins can be observed only with existing analytics consent. Password login alone does not qualify as meaningful activity.|
|Native opens|private.native_app_opens by Sydney day. Opt-in native launches and returns after 30 seconds away. Includes staff. No customer identifier, event time or web denominator. First observed on 7 December 2026.|
|Retention|Cohorts use registered profiles. Exact day 1, 7, 30 and days 22–28 for week four. Each elapsed window uses the snapshot day, even for a historical acquisition period. Immature rows are excluded from the denominator. Monthly retention uses adjacent closed months. Activity is an observed lower bound.|
|Payments|Commercial money-recorded provider receivable lines in AUD_CENTS journals. Charge journal ID ends with :charge matching receipt key. Negative non-charge movements are reported net. Review status is current. Refunds are not separately classified as disputes. Current lots with a receipt are distinguished from unlinked inventory that may include seller proceeds.|
|Accounting|No estimates of recognised revenue, commissions in cash, taxes or bank settlements. Complete confirmed calendar months are necessary for financial measures. Deposits less paid outflows excludes double deduction of withheld fees. Costs include variable costs once. Contribution equals recognised less variable cost. Closing amounts are last balances. Monthly burn averages positive monthly deficits. Confirm recognition policy with the accountant before entering a close.|
|Economy|Commercial pack product type, price, award and referral links, creation and actual opening timestamps. Card creation uses original pack recipient. Current holdings use current owner. All catalogue lifetime caps less issued counters including legacy issuance are separate from current draw eligibility. Core supply is unlimited.|
|Marketplace|Listing creation by matching seller and original list audit. Completed sales use sold_at. Swaps require completed status and a completed-swap audit. Both sides must qualify. Listing cohort conversion measures sales by the end of the period. Credits are internal units only.|
|Competition|Published gridiron entries after opener with nonempty slots. Carry counts as participation only after that round starts. Early saves do not prove all players locked. Historical private team creation, submitted versus carried teams, other sports and prize allocations lack a consistent event ledger.|
|Acquisition|Bound friend claims and legacy referral signups take precedence. Referral packs use issuance references, not retail values. Tagged source and platform are accepted only for opted-in completed registrations. No referrer, campaign free text, fingerprint, URL, IP or click ID is stored. Current signup does not expose a general analytics grant. No positive analytics grants were found at audit. Use Unknown for absent attribution. No ad network linkage or attribution across installs is assumed.|
|Spend|Owner-entered marketing and influencer occurrences within period. Blended cost divides spend by all registrations. Matched acquisition costs and gross ROAS use the same signup window and channel, before refunds, with varying time since signup. Payback requires confirmed cohort contribution.|
|Targets|Founder-specified count targets apply January to March 2027. Ratio goals persist unless manually overridden for a month. Results use the selected calendar month, with current-day figures partial. No straight-line forecasts for ratios. Lower is better for cost and payback.|
|Exports|Print to PDF or export CSV from Investor Reports. No individual names, IDs, expense audit records or case notes. Scenario inputs remain on the device. Primary-issue arithmetic only. Small cohorts and exact amounts are confidential. Review prior to distribution.|

## Release and rollback

Production baseline 6ccb69ff45e646f7dbd93e64526b162c84b1258d, Vercel dpl_6pTNwzChxsqZZ8s2Hm5cknfd8FJw. Before migration the Supabase CLI confirmed physical recovery through 18 December 2026 08:42:15 UTC with PITR enabled. No restore performed. The migration adds private objects only. No public table or existing function is replaced.

If rollback is needed, confirm current domains and re-promote the preceding known-good web deployment, preserving credentials. Disable the dynasty-private-founder-inbox job via cron.alter_job with active false. Revoke docked_app execute grants for founder_read(), founder_write(uuid,text,jsonb) and founder_signal(uuid,text,text) if isolating the reporting layer. Keep manual ledgers and dispatch history intact. Recheck owner access, health and customer routes. Never restore over operational customer data for a dashboard rollback.

## Metric dictionary

The report exports per-KPI definitions. Source and coverage follow the groups above.

- **Total registered**. Profiles created by period end, including subsequently disabled customers. Internal identities excluded.
- **New registrations**. New commercial profiles created in Sydney dates.
- **Verified registrations**. Signups in this period with both email and phone verified by period end.
- **Incomplete registrations**. New profiles missing either verification at period end.
- **Verification conversion**. Both verifications divided by new profiles. Starts before profile creation are unobserved.
- **Verified customers**. Registered by period end with both confirmations and a matched phone claim.
- **Customer growth**. Registrations divided by opening registered base.
- **Active customers**. Distinct members with an opened pack, posted purchase, authored chat, market action or consented team save. Excludes passive opens, login, refreshes and automatic team carry.
- **Active share**. Active eligible members divided by non-disabled members at period end.
- **App opens**. Anonymous opt-in native opens including internal traffic. First observation 2026-12-07. Partial before coverage. No member attribution.
- **Opens per active customer**. Anonymous opens cannot be joined to an active customer cohort.
- **DAU**. Distinct meaningful activity on the last Sydney day.
- **WAU**. Distinct meaningful activity in the last seven Sydney days.
- **MAU**. Distinct meaningful activity in the trailing 30 days. Scorecard uses calendar month.
- **DAU / MAU**. Last-day active share of trailing 30 days.
- **WAU / MAU**. Last-seven-day active share of trailing 30 days.
- **New active**. Active and registered during period.
- **Existing active**. Active members who registered before the period.
- **Inactive 30 days**. Eligible for at least 30 days with no activity in trailing 30. A risk signal, not cancellation.
- **Reactivated**. First activity this period after 30 clear days, with earlier activity.
- **Observed password logins**. Distinct opted-in customers with successful interactive password authentication. Other login paths and session length unobserved.
- **Session duration**. No reliable session end event.
- **Day 1 return**. Registration cohort active on days 1–1 after signup. Only elapsed windows as of the snapshot.
- **Day 7 return**. Registration cohort active on days 7–7 after signup. Only elapsed windows as of the snapshot.
- **Day 30 return**. Registration cohort active on days 30–30 after signup. Only elapsed windows as of the snapshot.
- **Week 4 return**. Registration cohort active on days 22–28 after signup. Only elapsed windows as of the snapshot.
- **Monthly retention**. Previous calendar month active members also active in last complete selected month.
- **Gross credit purchases**. Posted production provider receivables before refunds. Includes review items. Spending credits does not create another receipt.
- **Purchases under review**. Posted gross currently marked REVIEW. Included above.
- **Net refunds**. Net non-charge movements on provider receivables. Separate dispute classification unavailable.
- **Net customer payments**. Posted customer payments less net refunds, before fees and taxes. Settlement is separate.
- **Posted purchases**. Charge journals, one per provider receipt including reviews.
- **Purchased status**. Posted purchases currently in PURCHASED state.
- **Failed / chargebacks**. No complete declined checkout or chargeback event stream.
- **Paying customers**. Distinct customers with a posted charge in this period.
- **New paying customers**. First ever posted charge in period.
- **Returning payers**. Period payers with an earlier purchase.
- **Average purchase**. Gross per posted charge.
- **Gross per payer**. Gross per unique paying customer.
- **Gross per active**. Gross per meaningful active customer.
- **Payer conversion**. Paying divided by active customers in period.
- **30-day repeat**. First-time payers with another charge by day 30 inclusive, including same-day purchases. Mature first-purchase cohorts only (eligible count shown).
- **Top five payer share**. Gross concentration, suppressed below five payers.
- **Receipt-linked credits**. Remaining balances now. Unlinked lots can include seller proceeds, so promotional balance is unconfirmed.
- **Other credit lots**. Remaining balances now. Unlinked lots can include seller proceeds, so promotional balance is unconfirmed.
- **Packs opened**. By opening date rather than purchase date.
- **Core opened**. Product tier on opened packs.
- **Standard opened**. Product tier on opened packs.
- **Premium opened**. Product tier on opened packs.
- **Free packs opened**. Zero recorded pack price at issuance.
- **Paid packs opened**. Positive recorded credit price.
- **Customers opening packs**. Distinct recipients of packs opened.
- **Packs per opener**. Opened packs per distinct opener.
- **Pack spend**. Internal credits spent at issuance, separate from cash.
- **Award packs issued**. Award-linked packs at issuance including promotions.
- **Promotion awards**. Award reason PROMOTION.
- **Cards issued**. New card instances for eligible pack recipients, including unopened packs.
- **Held by active**. Current card owners grouped by selected period activity.
- **Held by other customers**. Current card owners grouped by selected period activity.
- **Marketplace activity**. Unique members submitting market actions or trade messages. Cross-sport measure.
- **Listings created**. Listing created in this period per matching original audit record.
- **Active listings**. Current OPEN inventory only.
- **Completed sales**. Completed sales by sale date between customer accounts. Segment follows seller.
- **Completed swaps**. Completed customer swaps by completion audit time. Segment follows maker and requested card.
- **Unique buyers**. Distinct buyers in completed customer sales.
- **Unique sellers**. Distinct sellers in completed customer sales.
- **Private offers**. Trade-room price messages across all sports.
- **Swap proposals**. Customer-to-customer proposals created, including unsuccessful ones.
- **Market volume**. Gross completed trade value. Internal volume only.
- **Commission**. Recorded listing fees on customer sales.
- **Swap fees**. Recorded completed swap fees.
- **Average sale**. Gross credit volume per sale.
- **Listing conversion**. Listings created in period sold by its end to a customer.
- **Time to sell**. Mean elapsed time from recorded listing to sale.
- **Saved teams**. Current nonempty personal teams, independent of round entries. Historic creation times unavailable.
- **Competition participants**. Unique nonempty published American Football entries in rounds started, including carried rosters. Other competitions lack a reliable entry ledger.
- **New participants**. First recorded participation in the selected season and format during period.
- **Returning participants**. Earlier qualifying round in the selected history.
- **Round entries**. Nonempty entries including carry. Manual submissions cannot be isolated.
- **Saved by opener**. Latest saved version no later than first kickoff. Per-player rolling locks mean full team lock time is unknown.
- **Entries per participant**. Distinct round and format entries per participant.
- **Prizes and commitments**. Cash and pack awards cannot yet be linked reliably to a competition. Prize expenses are entered separately.
- **Marketing spend**. Manual marketing and influencer occurrences. Partial until reconciled.
- **Blended cost per signup**. All recorded marketing spend per new profile.
- **Paid cost per verified**. Tagged advertising, influencer and partnership spend divided by verified paid-channel signups.
- **CAC payback**. Requires confirmed contribution by cohort and matched spend.
- **Referral share**. Registration with a bound referral claim or legacy referral record.
- **Referral registrations**. Referred profiles created during the period, deduplicated by member.
- **Verified referrals**. Referred profiles verified by period end.
- **Referral verification**. Verified share of referred signups. Anonymous referral clicks unavailable.
- **Email invite conversion**. Sent invitations in period with a joined account as of now. All sponsors including owners.
- **Referred participants**. Referred signup cohort with a started American Football round in period.
- **Referred payers**. Referred signup cohort with purchases by period end.
- **Repeat referred buyers**. Referred signups making two or more purchases by period end.
- **Repeat-buyer gross**. All posted charges from referred signups who purchased more than once, including their first charge.
- **Incremental reward cost**. No confirmed unit costs. Pack retail prices are excluded.
- **Expense register**. Entered one-off and recurring occurrences. Manual, may be incomplete.
- **Recognised revenue**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register.
- **Operating expenses**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register.
- **Tax**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register.
- **Provider fees**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register.
- **Settlements received**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register.
- **Contribution**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Recognised less variable costs.
- **Operating result**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Recognised less total operating costs.
- **Contribution margin**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Contribution divided by recognised revenue.
- **Cash flow**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Deposits less cash outflows excluding withheld fees.
- **Monthly cash burn**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Mean monthly positive cash deficit.
- **Break-even gap**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Recognised revenue shortfall at unchanged cost.
- **Outstanding settlements**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Closing balance.
- **Outstanding commitments**. Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register. Closing balance.
- **Repeat buyers**. Payers with at least two posted charges by the period end.
