set local lock_timeout='4s';
set local statement_timeout='90s';
do $release$
declare
  old_terms constant text := '2026-11-23-commercial-purchaser-market-v3';
  terms constant text := '2026-11-28-seasonal-market-v4';
  source constant text := 'MARKET_RELEASE_SOURCE';
  evidence constant text := 'Founder confirmed on 28 November 2026 that purchaser-only access and the proposer fee were Docked pricing choices. The Founder approved Sydney free trade periods for eligible verified members with no prior purchase, free swaps during the period, closed swaps after it, and ongoing fixed-price sales with an uncapped 5% seller fee on new or repriced listings. Existing Australian clearance attested on 23 November covers resale and Play-credit payments. In-app spending only.';
  today date := (clock_timestamp() at time zone 'Australia/Sydney')::date;
  states text[] := array['ACT','NSW','NT','QLD','SA','TAS','VIC','WA'];
  rows_changed integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('docked-coordinated-paid-launch',0))
    or not pg_try_advisory_xact_lock(71820342) then raise exception 'Concurrent release or settlement'; end if;
  if today>'2026-12-31'::date or not exists(select 1 from commercial_billing.control where id and environment='commercial'
    and sales_enabled and issuance_enabled and transfers_enabled and approvals->>'marketplaceTerms'=old_terms
    and approvals->>'marketplaceTrading'='until-revoked:'||old_terms
    and approvals @> '{"withdrawals":false,"prizes":false,"paidEntry":false,"nba":false}'::jsonb for update)
    or not exists(select 1 from commercial_billing.market_modes where singleton and listings and purchases and swaps for share)
    or not exists(select 1 from public_gameplay.policy where id and enabled and terms_version=old_terms and valid_until='infinity'::timestamptz for update)
    or exists(select 1 from private.market_period_revisions)
    or exists(select 1 from public_gameplay.rounds where enabled)
    or exists(select 1 from commercial_billing.card_swaps where state='OPEN')
    or exists(select 1 from commercial_billing.listings where state='OPEN' and price>40000)
    or exists(select 1 from commercial_billing.listings l join commercial_billing.cards c on c.id=l.card where l.state='OPEN' and l.seller<>c.owner_id)
    or exists(select 1 from commercial_billing.jobs where state='attention' or (state='pending' and attempts>0) or (state in('pending','working') and created_at<now()-interval '1 hour'))
    or exists(select 1 from commercial_billing.lines group by journal having sum(amount)<>0)
    or exists(select 1 from commercial_billing.lots where remaining<0 or remaining>original)
    then raise exception 'Marketplace baseline changed'; end if;
  insert into private.region_policies(country,state,version,effective_from,effective_to,review_at,approved,minimum_age,features,operators,notices,evidence,communication_rules,preview_community_only)
  select country,state,terms,now(),effective_to,review_at,approved,minimum_age,features,operators,notices,evidence||' Source '||source,communication_rules,preview_community_only
  from (select distinct on (r.state) r.country,r.state,r.version,r.effective_to,r.review_at,r.approved,r.minimum_age,r.features,r.operators,r.notices,r.communication_rules,r.preview_community_only
    from private.region_policies r where r.country='AU' and r.state=any(states) and r.effective_from<=now() and r.effective_to>now() order by r.state,r.effective_from desc,r.id desc) previous
  where version=old_terms and minimum_age=18 and approved and not preview_community_only and review_at>clock_timestamp();
  get diagnostics rows_changed=row_count; if rows_changed<>8 then raise exception 'Eight current regions required'; end if;
  update public_gameplay.policy set terms_version=terms,authority=evidence||' Source '||source where id;
  update commercial_billing.control set updated_at=clock_timestamp(),approvals=approvals||jsonb_build_object('marketplaceTerms',terms,'marketplaceTrading','until-revoked:'||terms,'marketplaceAuthority',evidence,'marketplaceSource',source) where id;
  insert into private.market_period_revisions(kind,revision,enabled,first_day,last_day) values('swaps',1,true,today,date '2026-12-31');
  insert into private.audit_events(actor,action,subject,details) values('approved-release-operator','seasonal_member_marketplace',source,
    jsonb_build_object('terms',terms,'previous',old_terms,'firstDay',today,'lastDay','2026-12-31','timeZone','Australia/Sydney','swapFee',0,'sellerFeePercent',5,'depositsRequiredInPeriod',false,'saleFeePolicy','credit-sale-5pct-v3'));
  if exists(select 1 from unnest(states) state where not public_gameplay.signup_allowed('AU',state,terms,'2026-11-17-privacy-clean-launch-v5'))
    or not (select is_open from commercial_billing.market_period('swaps')) then raise exception 'Marketplace eligibility postflight failed'; end if;
end $release$;
