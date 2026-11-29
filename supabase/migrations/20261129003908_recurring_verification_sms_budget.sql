-- An operator can attach a standing budget to the stable public hook identifier.
-- Each funded week has its own immutable spending history in the existing ledger.
create table sms_delivery.recurring_budgets (
  root_id text primary key references sms_delivery.windows(id),
  enabled boolean not null default false,
  starts_at timestamptz not null check (isfinite(starts_at)),
  budget_aud_cents integer not null check (budget_aud_cents between 100 and 5000),
  authority_reference text not null check (length(authority_reference)>=32),
  price_evidence_reference text not null check (length(price_evidence_reference)>=32),
  last_reserved_at timestamptz
);
alter table sms_delivery.recurring_budgets enable row level security;
revoke all on sms_delivery.recurring_budgets from public,anon,authenticated,service_role,docked_app,docked_beta_app;
alter table sms_delivery.windows add column recurring_root text references sms_delivery.recurring_budgets(root_id);
create index sms_attempt_time on sms_delivery.attempts(reserved_at);

alter function sms_delivery.reserve(text,text,uuid) rename to reserve_bounded;
alter function sms_delivery.finish(text,text,boolean) rename to finish_bounded;
revoke all on function sms_delivery.reserve_bounded(text,text,uuid),sms_delivery.finish_bounded(text,text,boolean)
  from public,anon,authenticated,service_role,docked_app,docked_beta_app;

create function sms_delivery.reserve(w text,f text,u uuid) returns text
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  policy sms_delivery.recurring_budgets;
  root sms_delivery.windows;
  recent sms_delivery.attempts;
  n timestamptz;
  week_start timestamptz;
  week_id text;
  last_week integer;
  last_hour integer;
  member_hour integer;
  member_minute integer;
  decision text;
begin
  if w is null or strpos(w,':')>0 or f is null or f !~ '^[a-f0-9]{64}$' or u is null then return 'denied'; end if;
  select * into policy from sms_delivery.recurring_budgets where root_id=w for update;
  if not found then return sms_delivery.reserve_bounded(w,f,u); end if;
  select * into strict root from sms_delivery.windows where id=w for share;
  n:=clock_timestamp();
  if not policy.enabled or not root.enabled or root.allowlist is not null or n<policy.starts_at then return 'denied'; end if;
  if not launch_transition.identity_allowed(u) or not exists(select 1 from auth.users where id=u and deleted_at is null
    and email_confirmed_at is not null and not coalesce(is_anonymous,false) and (banned_until is null or banned_until<=n))
    then return 'denied'; end if;

  -- Use elapsed hours in UTC. A Sydney daylight-saving change cannot shift the boundary.
  week_start:=date_bin(interval '168 hours',n,policy.starts_at);
  week_id:='week:'||w||':'||floor(extract(epoch from week_start))::bigint::text;
  -- Requests that straddle a boundary must use the original dispatch decision.
  select a.* into recent from sms_delivery.attempts a join sms_delivery.windows b on b.id=a.window_id
    where (b.recurring_root=w or b.id=w) and a.fingerprint=f
      and (a.window_id=week_id or a.reserved_at>=n-interval '1 hour')
    order by a.reserved_at desc limit 1;
  if found then
    if recent.user_id<>u then return 'denied'; end if;
    return recent.state;
  end if;

  -- Persist every A$1 reservation, including uncertain outcomes. Check the rolling
  -- ceiling and cooldowns across week boundaries as well as the individual week.
  select count(*),count(*) filter(where a.reserved_at>n-interval '1 hour'),
    count(*) filter(where a.user_id=u and a.reserved_at>n-interval '1 hour'),
    count(*) filter(where a.user_id=u and a.reserved_at>n-interval '60 seconds')
    into last_week,last_hour,member_hour,member_minute
    from sms_delivery.attempts a join sms_delivery.windows b on b.id=a.window_id
    where (b.recurring_root=w or b.id=w) and a.reserved_at>n-interval '168 hours';
  if (last_week+1)*100>policy.budget_aud_cents or last_hour>=30 or member_hour>=3 or member_minute>0 then return 'denied'; end if;
  insert into sms_delivery.windows(id,enabled,starts_at,expires_at,budget_aud_cents,authority_reference,price_evidence_reference,recurring_root)
    values(week_id,true,week_start,week_start+interval '168 hours',policy.budget_aud_cents,policy.authority_reference,policy.price_evidence_reference,w)
    on conflict(id) do nothing;
  decision:=sms_delivery.reserve_bounded(week_id,f,u);
  if decision='send' then
    update sms_delivery.recurring_budgets set last_reserved_at=n where root_id=w;
  end if;
  return decision;
end $$;

create function sms_delivery.finish(w text,f text,accepted boolean) returns void
language plpgsql security definer set search_path='' as $$
declare bound_id text;
begin
  if w is null or strpos(w,':')>0 then return; end if;
  select a.window_id into bound_id from sms_delivery.attempts a join sms_delivery.windows b on b.id=a.window_id
    where (b.recurring_root=w or b.id=w) and a.fingerprint=f
    order by a.reserved_at desc limit 1;
  if found then perform sms_delivery.finish_bounded(bound_id,f,accepted); end if;
end $$;
revoke all on function sms_delivery.reserve(text,text,uuid),sms_delivery.finish(text,text,boolean)
  from public,anon,authenticated,service_role,docked_beta_app;
grant execute on function sms_delivery.reserve(text,text,uuid),sms_delivery.finish(text,text,boolean) to docked_app;
