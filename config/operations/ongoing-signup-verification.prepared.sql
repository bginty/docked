-- Run transactionally after the recurring SMS budget migration and provider price check.
do $release$
declare
  hook_root constant text := 'au-paid-45ee31a5-2353-49f6-ac37-ca7619fbae5c';
  authority constant text := 'Owner approved ongoing Australian public phone verification, up to A$50 in each seven days until switched off, 2026-11-29.';
  tariff constant text := 'AU registered sender and single segment verified 2026-11-29. Tariff evidence SHA-256 150a7bc2cfc307f7ee25dd16a607dbb8060bc6af04d2791407c441d1af589a23.';
begin
  if not exists (select 1 from sms_delivery.windows where id=hook_root and enabled and allowlist is null
      and starts_at='2026-11-20T12:04:37.377Z' and expires_at='2026-11-27T12:04:37.377Z' and budget_aud_cents=5000 for update)
    or exists (select 1 from sms_delivery.windows where id<>hook_root and allowlist is null and enabled and expires_at>now())
    or exists (select 1 from sms_delivery.recurring_budgets)
    then raise exception 'Unexpected public SMS budget baseline'; end if;
  insert into sms_delivery.recurring_budgets(root_id,enabled,starts_at,budget_aud_cents,authority_reference,price_evidence_reference)
    values(hook_root,true,clock_timestamp(),5000,authority,tariff);
  insert into private.audit_events(actor,action,subject,details)
    values('approved-release-operator','activate_recurring_signup_sms',hook_root,
      jsonb_build_object('rollingHours',168,'budgetAudCents',5000,'reserveAudCents',100,'authority',authority,'priceEvidence',tariff));
end $release$;
