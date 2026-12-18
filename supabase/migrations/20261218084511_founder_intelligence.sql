-- Additive, private reporting boundary. Never update an operational ledger row.
create table private.founder_records (
  seq bigint generated always as identity primary key,
  actor uuid not null, at_time timestamptz not null default clock_timestamp(),
  request uuid not null unique, kind text not null check(kind in ('expense','target','delivery','close')),
  payload jsonb not null check(jsonb_typeof(payload)='object' and pg_column_size(payload)<4096)
);
create index founder_history on private.founder_records(kind,actor,seq desc);
create table private.founder_dispatch (
  recipient uuid not null, cadence text not null, starts date not null, ends date not null,
  generated timestamptz not null default now(), threshold numeric not null, summary jsonb not null,
  primary key(recipient,ends,cadence)
);
create table private.founder_cache (
  singleton boolean primary key default true check(singleton),
  refreshed timestamptz not null, facts jsonb not null
);
alter table private.founder_records enable row level security;
alter table private.founder_dispatch enable row level security;
alter table private.founder_cache enable row level security;
revoke all on private.founder_records,private.founder_dispatch,private.founder_cache from public,anon,authenticated,docked_app,service_role;
revoke all on sequence private.founder_records_seq_seq from public,anon,authenticated,docked_app,service_role;

-- Purpose-limited daily consented events. No URLs, devices, tokens or message bodies.
create table private.founder_signals(
  member uuid references public.profiles(id) on delete cascade, d date not null,
  kind text not null check(kind in ('Login','Team')), sport text not null check(sport in ('nfl','afl','nrl','')),
  primary key(member,d,kind,sport)
);
alter table private.founder_signals enable row level security;
revoke all on private.founder_signals from public,anon,authenticated,docked_app,service_role;
create function private.founder_signal(u uuid, event_name text, game text)
returns void language sql security definer set search_path='' set timezone='Australia/Sydney' as $$
 insert into private.founder_signals(member,d,kind,sport)
 select p.id,current_date,event_name,game from public.profiles p where p.id=u and p.disabled_at is null
 and coalesce((select granted from private.consent_events where user_id=u and purpose='analytics' order by created_at desc limit 1),false)
 on conflict do nothing;
$$;
revoke all on function private.founder_signal(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function private.founder_signal(uuid,text,text) to docked_app;

create function private.founder_facts() returns jsonb language sql stable security definer
set search_path='' set timezone='Australia/Sydney' as $facts$
with population as materialized (
 select p.id, p.created_at::date d, p.disabled_at::date disabled, case when p.country ~ '^[A-Z]{2}$' then p.country end country,
 case when p.state ~ '^[A-Z]{2,3}$' then p.state end region,
 case when (a.raw_app_meta_data->>'email_ownership_verified') is distinct from 'false'
 and (a.raw_app_meta_data->>'preview_invitation_confirmed') is distinct from 'true' then a.email_confirmed_at::date end e,
 case when a.phone_confirmed_at<=now() and exists(select 1 from private.verified_phone_claims pc where pc.user_id=p.id and pc.canonical_phone=regexp_replace(a.phone,'^\+','')) then a.phone_confirmed_at::date end v,
 case when exists(select 1 from private.roles r where r.user_id=p.id) then 'Staff and owners'
 when not launch_transition.identity_allowed(p.id) or a.id is null or a.deleted_at is not null then 'Retired or restricted'
 when a.is_anonymous or a.raw_app_meta_data->>'preview_fixture'='true' or lower(a.email) ~ '(@example\.|\.invalid$|\+test@|^synthetic[+.])' then 'Test or anonymous'
 else 'Customer' end scope
 from public.profiles p left join auth.users a on a.id=p.id
), m as materialized (
 select row_number() over (order by p.id) i,p.*,
 case when c.joined is not null then c.entry_method when rs.joined is not null then 'legacy' end method,
 case when c.joined is not null or rs.joined is not null then 'Referral' else split_part(ac.channel,':',1) end channel,
 nullif(split_part(ac.channel,':',2),'') platform
 from population p left join private.friend_pack_claims c on c.joined=p.id
 left join private.referral_signups rs on rs.joined=p.id
 left join (select distinct on (user_id) user_id,channel from private.analytics_events where event='signup_completed' and channel is not null order by user_id,created_at) ac on ac.user_id=p.id
 where scope='Customer'
), cash as materialized (
 select m.i,j.created_at::date d, r.provider, l.amount cents, j.id=r.key||':charge' charge, r.state, r.tax_cents tax, coalesce(p.scope,'Unmatched') scope
 from commercial_billing.journals j join commercial_billing.lines l on l.journal=j.id
 join commercial_billing.receipts r on r.key=j.receipt and r.environment='commercial' and r.money_recorded and l.account='provider:'||r.provider||':receivable'
 left join population p on p.id=r.member_id left join m on m.id=r.member_id where j.unit='AUD_CENTS'
), listings as materialized (
 select s.i,b.i buyer, l.price,l.fee,l.state,l.sold_at::date sold,a.ts::date d,round(extract(epoch from l.sold_at-a.ts)/3600,1) hours,
 def.sport,def.rarity
 from commercial_billing.listings l join m s on s.id=l.seller left join m b on b.id=l.buyer
 join commercial_billing.cards c on c.id=l.card join commercial_billing.definitions def on def.id=c.definition
 left join (select actor, details->'result'->>'listing' listing,min(created_at) ts from commercial_billing.audit
 where action='market-request' and details->>'kind' in ('list','list-core-swap','list-for-swaps') group by 1,2) a on a.actor=l.seller::text and a.listing=l.id::text
), exchanges as materialized (
 select m.i,b.i other, s.state,s.fee,s.created_at::date d,a.ts::date sold,def.sport,def.rarity
 from commercial_billing.card_swaps s join m on m.id=s.maker join m b on b.id=s.taker
 join commercial_billing.cards c on c.id=s.requested join commercial_billing.definitions def on def.id=c.definition
 left join (select reference,min(created_at) ts from commercial_billing.audit where action='completed-swap' group by 1) a on a.reference='swap:'||s.id
), touches as (
 select m.i,l.created_at::date d,'Social' kind from private.lounge_messages l join private.social_profiles sp on sp.id=l.author_id join m on m.id=sp.user_id where not coalesce(l.as_docked,false)
 union all select m.i,l.created_at::date,'Social' from private.lounge_direct_messages l join private.social_profiles sp on sp.id=l.sender join m on m.id=sp.user_id
 union all select m.i,a.created_at::date,case when a.kind='price' then 'Price offer' else 'Trade chat' end from commercial_billing.market_messages a join m on m.id=a.author
 union all select m.i,a.created_at::date,'Market' from commercial_billing.audit a join m on m.id::text=a.actor
 where a.action='market-request' and a.details->>'kind' in ('list','list-core-swap','list-for-swaps','reprice-listing','buy','cancel-listing','offer-swap','accept-swap','cancel-swap','reject-swap')
 union all select m.i,a.d,a.kind from private.founder_signals a join m on m.id=a.member
), packs as (
 select m.i,p.created_at::date d,p.opened_at::date opened,p.product->>'sport' sport,p.product->>'type' kind,p.price,
 p.award_id is not null award, a.reason='PROMOTION' promo, p.referral_spin_id is not null or p.friend_claim is not null referral
 from commercial_billing.packs p join m on m.id=p.member_id left join commercial_billing.pack_awards a on a.id=p.award_id
)
select jsonb_build_object(
 'today',current_date,'stamp',now(),
 'people',(select jsonb_agg(to_jsonb(t)-'id'-'scope') from m t),
 'excluded',(select jsonb_agg(t) from(select scope,d,count(*) n from population where scope<>'Customer' group by 1,2)t),
 'payments',(select jsonb_agg(t) from cash t),
 'opens',(select jsonb_agg(t) from(select sydney_day d,count(*) n from private.native_app_opens group by 1)t),
 'actions',(select jsonb_agg(t) from(select i,d,kind,count(*) n from touches group by 1,2,3)t),
 'packs',(select jsonb_agg(t) from(select *,count(*) n from packs group by i,d,opened,sport,kind,price,award,promo,referral)t),
 'supply',(select jsonb_agg(t) from(select rarity,sport,sum(lifetime_cap-issued) remaining,sum(issued) issued from commercial_billing.definitions group by 1,2)t),
 'issues',(select jsonb_agg(t) from(select m.i,c.created_at::date d,sport,rarity,count(*) n from commercial_billing.cards c join commercial_billing.definitions def on def.id=c.definition join commercial_billing.packs p on p.id=c.pack join m on m.id=p.member_id group by 1,2,3,4)t),
 'held',(select jsonb_agg(t) from(select i,sport,count(*) n from commercial_billing.cards c join m on m.id=c.owner_id join commercial_billing.definitions def on def.id=c.definition group by 1,2)t),
 'wallet',(select jsonb_agg(t) from(select i,receipt is not null paid,sum(remaining) n from commercial_billing.lots join m on m.id=member_id group by 1,2)t),
 'listings',(select jsonb_agg(t) from listings t),'swaps',(select jsonb_agg(t) from exchanges t),
 'invites',(select jsonb_agg(t) from(select sent_at::date d,count(*) n,count(joined) joined from private.friend_mail_invites where sent_at is not null group by 1)t),
 'teams',(select jsonb_agg(t) from(select m.i,mode,sport from public_gameplay.personal_teams join m on m.id=member where jsonb_array_length(selections)>0)t),
 'entries',(select jsonb_agg(t) from(select m.i,'nfl' sport,season,week,mode,w.locks_at::date d,
 e.entered_at_opener opener,e.saved_at<=w.locks_at early
 from public_gameplay.gridiron_entries e join public_gameplay.gridiron_weeks w using(season,week)
 join m on m.id=e.member where w.published and w.locks_at<=now() and jsonb_array_length(e.slots)>0)t),
 'internalTrades',(select jsonb_agg(t) from (select l.sold_at::date d,'Sales' kind,count(*) n,sum(l.price) volume,sum(l.fee) fees from commercial_billing.listings l where l.state='SOLD' and (not exists(select 1 from m where m.id=l.seller) or not exists(select 1 from m where m.id=l.buyer)) group by 1 union all select a.created_at::date,'Swaps',count(*),null,sum(s.fee) from commercial_billing.card_swaps s join commercial_billing.audit a on a.action='completed-swap' and a.reference='swap:'||s.id where s.state='COMPLETED' and (not exists(select 1 from m where m.id=s.maker) or not exists(select 1 from m where m.id=s.taker)) group by 1)t),
 'sports',(select jsonb_agg(sport) from public_gameplay.sports where visible and play_enabled)
) as facts
$facts$;
revoke all on function private.founder_facts() from public,anon,authenticated,docked_app,service_role;

create function private.founder_read() returns jsonb language plpgsql security definer
set search_path='' set timezone='Australia/Sydney' as $$
declare owner_id uuid:=private.public_owner_actor(); snapshot jsonb;
begin
 select facts into snapshot from private.founder_cache where refreshed>=now()-interval '10 minutes' and refreshed::date=current_date;
 if snapshot is null then
   perform pg_advisory_xact_lock(hashtextextended('private.founder_read',0));
   select facts into snapshot from private.founder_cache where refreshed>=now()-interval '10 minutes' and refreshed::date=current_date;
   if snapshot is null then
     snapshot:=private.founder_facts();
     insert into private.founder_cache(refreshed,facts) values(now(),snapshot)
     on conflict(singleton) do update set refreshed=excluded.refreshed,facts=excluded.facts;
   end if;
 end if;
 return snapshot || jsonb_build_object(
 'records',(select jsonb_agg(jsonb_build_object('seq',seq,'time',at_time,'kind',kind,'data',payload) order by seq) from private.founder_records where kind<>'delivery' or actor=owner_id),
 'inbox',(select jsonb_agg(t) from (select starts,ends,cadence,generated,threshold,summary from private.founder_dispatch where recipient=owner_id order by ends desc limit 60)t));
end $$;

create function private.founder_write(req uuid, category text, data jsonb) returns void language plpgsql security definer
set search_path='' as $$
declare owner_id uuid:=private.public_owner_actor();
begin
 if category not in('expense','target','delivery','close') or data is null or jsonb_typeof(data)<>'object' then raise exception 'Invalid entry'; end if;
 if category='delivery' then
  if not (data ?& array['daily','weekly','monthly','threshold']) or (data->>'threshold')::numeric not between 1 and 100 then raise exception 'Invalid threshold'; end if;
 elsif category='expense' then
  if not (data ?& array['category','cost','start','frequency','channel']) or (data->>'cost')::numeric not between 0 and 100000000 then raise exception 'Invalid expense'; end if;
 elsif category='target' then
  if not(data ?& array['month','metric','value']) or (data->>'value')::numeric<=0 then raise exception 'Invalid target'; end if;
 elsif category='close' then
  if not(data ?& array['month','recognised','deposits','outflows','variable','expenses','fees','tax','owed','committed']) then raise exception 'Incomplete month'; end if;
 end if;
 insert into private.founder_records(actor,request,kind,payload) values(owner_id,req,category,data)
 on conflict(request) do nothing;
end $$;
revoke all on function private.founder_read(),private.founder_write(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.founder_read(),private.founder_write(uuid,text,jsonb) to docked_app;


-- Immutable, aggregate deliveries. No device notifications or customer-accessible links.
create function private.founder_digest(f jsonb, lo date, hi date) returns jsonb language sql stable
set search_path='' as $$
 with payments as (select i,d,cents from jsonb_to_recordset(f->'payments') t(i int,d date,cents bigint,charge boolean) where charge and i is not null),
 acts as (select i,kind from jsonb_to_recordset(f->'actions') t(i int,d date,kind text) where d between lo and hi and kind<>'Login'),
 active as (select i from acts union select i from payments where d between lo and hi union select i from jsonb_to_recordset(f->'packs') t(i int,opened date) where opened between lo and hi)
 select jsonb_build_object(
 'new',(select count(*) from jsonb_to_recordset(f->'people') t(d date) where d between lo and hi),
 'active',(select count(*) from active),
 'paying',(select count(distinct i) from payments where d between lo and hi),
 'repeatBuyers',(select count(*) from (select i from payments where d<=hi group by i having count(*)>1 and max(d)>=lo) g),
 'gross',(select coalesce(sum(cents),0)/100 from payments where d between lo and hi),
 'market',(select count(distinct i) from acts where kind in ('Market','Price offer','Trade chat')),
 'players',(select count(distinct i) from jsonb_to_recordset(f->'entries') t(i int,d date) where d between lo and hi));
$$;
revoke all on function private.founder_digest(jsonb,date,date) from public,anon,authenticated,docked_app,service_role;
create function private.founder_schedule() returns void language plpgsql security definer
set search_path='' set timezone='Australia/Sydney' as $$
declare snap jsonb; delivery record;
begin
 delete from private.founder_cache where refreshed<now()-interval '10 minutes';
 for delivery in
 select d.actor,f.k,f.start_at,(d.payload->>'threshold')::numeric as threshold
 from (select distinct on(actor) actor,payload,at_time from private.founder_records where kind='delivery' order by actor,seq desc)d
 join private.roles r on r.user_id=d.actor and r.role='owner'
 join public.profiles p on p.id=d.actor and p.disabled_at is null
 cross join lateral (values ('daily',current_date-1,true),('weekly',current_date-7,extract(isodow from current_date)=1),
 ('monthly',(current_date-interval '1 month')::date,extract(day from current_date)=1))f(k,start_at,due)
 where f.due and d.payload->>f.k='true' and d.at_time::date<current_date and extract(hour from now())>=6
 and not exists(select from private.founder_dispatch o where o.recipient=d.actor and o.ends=current_date-1 and o.cadence=f.k)
 loop
   if snap is null then snap:=private.founder_facts(); end if;
   insert into private.founder_dispatch(recipient,cadence,starts,ends,threshold,summary)
   values(delivery.actor,delivery.k,delivery.start_at,current_date-1,delivery.threshold,
    jsonb_build_object('current',private.founder_digest(snap,delivery.start_at,current_date-1),
    'prior',private.founder_digest(snap,case when delivery.k='monthly' then (delivery.start_at-interval '1 month')::date else delivery.start_at-(current_date-delivery.start_at) end,delivery.start_at-1)))
   on conflict do nothing;
 end loop;
end $$;
revoke all on function private.founder_schedule() from public,anon,authenticated,docked_app,service_role;
select cron.schedule('dynasty-private-founder-inbox','17 * * * *','select private.founder_schedule()');
