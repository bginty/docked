-- Activation requires a separate decision on the published distribution. Basis points total 10,000.
create table private.referral_policy (
 singleton boolean primary key check (singleton),
 enabled boolean not null default false,
 weights integer[],
 phone_pepper uuid not null default gen_random_uuid(),
 check (not enabled or weights is not null),
 check (weights is null or (coalesce(array_dims(weights)='[1:3]',false) and array_position(weights,null) is null
   and 0 <= all(weights) and 10000 >= all(weights) and weights[1]+weights[2]+weights[3]=10000))
);
insert into private.referral_policy(singleton) values(true);
create table private.referral_codes (
 member uuid primary key,
 code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
 issued_at timestamptz not null default clock_timestamp()
);
-- Account UUIDs stay in operational history following soft retirement. The API never returns invitee identities.
create table private.referral_signups (
 joined uuid primary key,
 sponsor uuid not null references private.referral_codes(member),
 weights integer[] not null, recorded_at timestamptz not null default clock_timestamp(),
 check(joined<>sponsor)
);
create index referral_signups_by_sponsor on private.referral_signups(sponsor);
-- The first two bytes of a version-4 UUID are random. Reject the short tail
-- before taking the remainder so all 10,000 buckets are equally likely.
create function private.referral_draw() returns integer
language plpgsql volatile set search_path='' as $$
declare bytes bytea; sample integer;
begin
 loop
  bytes:=uuid_send(gen_random_uuid());
  sample:=get_byte(bytes,0)*256+get_byte(bytes,1);
  if sample<60000 then return sample%10000; end if;
 end loop;
end $$;
create table private.referral_spins (
 id uuid primary key default gen_random_uuid(),
 joined uuid unique not null references private.referral_signups(joined),
 phone_fingerprint bytea unique not null,
 draw integer not null default private.referral_draw() check(draw between 0 and 9999),
 granted_at timestamptz not null default clock_timestamp(),
 pack uuid unique references commercial_billing.packs(id),
 redeemed_at timestamptz,
 check ((pack is null)=(redeemed_at is null))
);
alter table private.referral_policy enable row level security;
alter table private.referral_codes enable row level security;
alter table private.referral_signups enable row level security;
alter table private.referral_spins enable row level security;
revoke all on private.referral_policy,private.referral_codes,private.referral_signups,private.referral_spins
 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

-- Signup calls these only for an explicit code. Binding occurs in the transaction creating the new profile.
create function private.referral_code_available(p_code text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.referral_codes c join public.profiles p on p.id=c.member
 where c.code=p_code and p.disabled_at is null and private.public_phone_verified(c.member)
 and exists(select from private.referral_policy where enabled))
$$;
create function private.bind_signup_referral(p_joined uuid,p_code text) returns boolean
language sql security definer set search_path='' as $$
 with bound as (
 insert into private.referral_signups(joined,sponsor,weights)
 select u.id,c.member,policy.weights from private.referral_codes c
 join auth.users u on u.id=p_joined and u.created_at>=c.issued_at and u.deleted_at is null
 join public.profiles p on p.id=u.id and p.disabled_at is null
 cross join private.referral_policy policy
 where policy.enabled and c.code=p_code and c.member<>u.id and private.public_phone_verified(c.member)
 and u.created_at>=clock_timestamp()-interval '10 minutes' and launch_transition.identity_allowed(u.id)
 on conflict(joined) do nothing returning joined)
 select exists(select from bound)
$$;

-- Both the verified signup callback and the sponsor's panel can reconcile an outstanding referral.
-- The unique constraints arbitrate concurrent grants and re-registration with the same number.
create function private.qualify_referrals(p_actor uuid,p_as_sponsor boolean,p_terms text,p_privacy text) returns void
language sql security definer set search_path='' as $$
 insert into private.referral_spins(joined,phone_fingerprint)
 select s.joined,sha256(convert_to(schedule.phone_pepper::text||':'||c.canonical_phone||':'||schedule.phone_pepper::text,'UTF8'))
 from private.referral_signups s join private.verified_phone_claims c on c.user_id=s.joined
 cross join private.referral_policy schedule
 where schedule.enabled and p_actor=auth.uid()
 and (case when p_as_sponsor then s.sponsor=p_actor else s.joined=p_actor end)
 and not exists(select from private.referral_spins earned where earned.joined=s.joined)
 and commercial_billing.market_party_allowed(p_actor,s.joined,p_terms,p_privacy)
 and commercial_billing.market_party_allowed(p_actor,s.sponsor,p_terms,p_privacy)
 and not exists(select from private.owner_customer_restrictions r where r.user_id in(s.joined,s.sponsor) and r.restricted_at is not null)
 and not exists(select from commercial_billing.recovery_cases h where h.member_id in(s.joined,s.sponsor) and h.state='OPEN')
 order by s.recorded_at,s.joined on conflict do nothing
$$;
create function commercial_billing.confirm_referral(p_terms text,p_privacy text) returns void
language sql security definer set search_path='' as $$
 select private.qualify_referrals(auth.uid(),false,p_terms,p_privacy)
$$;
create function commercial_billing.referral_panel(p_terms text,p_privacy text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m uuid:=auth.uid(); schedule private.referral_policy%rowtype; own_code text; n integer; first_spin jsonb;
begin
 select * into strict schedule from private.referral_policy where singleton for share;
 if not schedule.enabled then return jsonb_build_object('enabled',false); end if;
 if not commercial_billing.market_party_allowed(m,m,p_terms,p_privacy) then raise exception 'Member unavailable'; end if;
 insert into private.referral_codes(member) values(m) on conflict(member) do nothing;
 select code into strict own_code from private.referral_codes where member=m;
 perform private.qualify_referrals(m,true,p_terms,p_privacy);
 select count(*) into n from private.referral_spins t join private.referral_signups s using(joined)
 where s.sponsor=m and t.pack is null;
 select jsonb_build_object('id',t.id,'weights',s.weights) into first_spin
 from private.referral_spins t join private.referral_signups s using(joined)
 where s.sponsor=m and t.pack is null order by t.granted_at,t.id limit 1;
 return jsonb_build_object('enabled',true,'code',own_code,'available',n,'next',first_spin,'weights',schedule.weights);
end $$;
-- The customer can neither see nor supply the draw. An allocator failure leaves the earned outcome intact.
create function commercial_billing.redeem_referral_spin(p_spin uuid,p_sport text,p_terms text,p_privacy text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m uuid:=auth.uid(); existing uuid; weights integer[]; draw integer; cards integer; earned uuid;
begin
 if not exists(select from private.referral_policy where enabled for share)
 or not commercial_billing.market_party_allowed(m,m,p_terms,p_privacy)
 or p_sport is null or p_sport not in ('afl','nfl','nrl')
 then raise exception 'Referral unavailable'; end if;
 select t.pack,s.weights,t.draw into existing,weights,draw from private.referral_spins t join private.referral_signups s using(joined)
 where t.id=p_spin and s.sponsor=m for update of t;
 if not found then raise exception 'Spin unavailable'; end if;
 if existing is not null then
   return (select jsonb_build_object('id',p.id,'count',p.product->'cards','sport',p.product->'sport')
           from commercial_billing.packs p where p.id=existing and p.member_id=m);
 end if;
 cards:=case when draw<weights[1] then 1 when draw<weights[1]+weights[2] then 3 else 9 end;
 earned:=commercial_billing.issue_core_reward(m,p_sport,cards,'referral',p_spin::text);
 if earned is null then raise exception 'Pack unavailable'; end if;
 update private.referral_spins set pack=earned,redeemed_at=clock_timestamp() where id=p_spin;
 return jsonb_build_object('id',earned,'count',cards,'sport',p_sport);
end $$;
revoke all on function private.referral_code_available(text),private.bind_signup_referral(uuid,text),
 private.qualify_referrals(uuid,boolean,text,text),commercial_billing.confirm_referral(text,text),
 private.referral_draw(),commercial_billing.referral_panel(text,text),commercial_billing.redeem_referral_spin(uuid,text,text,text)
 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
grant execute on function private.referral_code_available(text),private.bind_signup_referral(uuid,text) to docked_app;
grant execute on function commercial_billing.referral_panel(text,text),commercial_billing.redeem_referral_spin(uuid,text,text,text) to docked_commercial_app;
grant execute on function commercial_billing.confirm_referral(text,text) to docked_commercial_app;
