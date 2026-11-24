-- A verified referral pays for one Standard pack without creating a wallet lot.
-- The API uses the existing Standard catalogue, draw and serial allocator in the
-- same transaction as the reservation. A partial or detached grant cannot commit.
alter table private.referral_spins
 add column standard_sport text,
 add column standard_size integer,
 add column standard_txid bigint,
 add constraint referral_standard_reservation check (
   (standard_txid is null and standard_sport is null and standard_size is null)
   or (standard_txid is not null and standard_sport is not null and standard_sport in ('afl','nfl','nrl')
       and standard_size is not null and standard_size in (1,3,9)));

alter table commercial_billing.packs add column referral_spin_id uuid references private.referral_spins(id);
alter table commercial_billing.packs drop constraint commercial_pack_price_origin;
alter table commercial_billing.packs add constraint commercial_pack_price_origin check (
 (referral_spin_id is null and core_reward_id is null and award_id is null and award_index is null and price>0) or
 (referral_spin_id is null and core_reward_id is null and award_id is not null and award_index is not null and award_index between 0 and 19 and price=0 and funding='[]'::jsonb) or
 (referral_spin_id is null and core_reward_id is not null and core_reward_id=id and award_id is null and award_index is null and price=0 and funding='[]'::jsonb) or
 (referral_spin_id is not null and referral_spin_id=id and core_reward_id is null and award_id is null and award_index is null and price=0 and funding='[]'::jsonb)
);

create function commercial_billing.issue_referral_standard(p_member uuid,p_sport text,p_count integer,p_spin uuid)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if commercial_billing.reward_member(p_member) is not true then raise exception 'Referral eligibility required'; end if;
 update private.referral_spins t set standard_sport=p_sport,standard_size=p_count,standard_txid=txid_current()
 from private.referral_signups s where s.joined=t.joined and s.sponsor=p_member and t.id=p_spin
 and t.pack is null and t.standard_txid is null;
 if not found then raise exception 'Unused referral spin required'; end if;
 return p_spin;
end $$;

-- After the header exists, its FK can be bound to the originating spin. Both
-- the card count and original custody are checked at commit, below.
create function private.bind_standard_referral_pack() returns trigger language plpgsql security definer set search_path='' as $$
declare qty integer:=(new.product->>'cards')::integer;
begin
 if new.referral_spin_id is null then return null; end if;
 if new.product->>'type' is distinct from 'STANDARD' or new.opened_at is not null or new.issuance_txid<>txid_current()
    or new.request<>new.referral_spin_id or new.member_id is distinct from auth.uid()
    or new.product->>'configurationHash' is null or jsonb_array_length(new.draw_evidence)<>qty
 then raise exception 'Exact Standard referral pack required'; end if;
 update private.referral_spins t set pack=new.id,redeemed_at=clock_timestamp()
 from private.referral_signups s where t.id=new.referral_spin_id and s.joined=t.joined and s.sponsor=new.member_id
 and t.standard_txid=txid_current() and t.standard_sport=new.product->>'sport' and t.standard_size=qty and t.pack is null;
 if not found then raise exception 'Current member referral reservation required'; end if;
 return null;
end $$;
create trigger bind_standard_referral_pack after insert on commercial_billing.packs
 for each row when (new.referral_spin_id is not null) execute function private.bind_standard_referral_pack();

create function private.check_standard_referral_complete() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from private.referral_spins t join private.referral_signups s using(joined)
    join commercial_billing.packs p on p.id=t.pack and p.referral_spin_id=t.id and p.member_id=s.sponsor
    where t.id=new.id and t.redeemed_at is not null
    and t.standard_size=(select count(*) from commercial_billing.cards c where c.pack=p.id and c.owner_id=s.sponsor
      and exists(select from commercial_billing.ownership_events o where o.card=c.id and o.to_member=s.sponsor and o.reference='pack:'||p.id::text)))
 then raise exception 'Every Standard referral card and original custody must commit together'; end if;
 return null;
end $$;
create constraint trigger require_standard_referral_complete after update of standard_txid on private.referral_spins
 deferrable initially deferred for each row when(new.standard_txid is not null) execute function private.check_standard_referral_complete();
revoke all on function commercial_billing.issue_referral_standard(uuid,text,integer,uuid),private.bind_standard_referral_pack(),private.check_standard_referral_complete()
 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create or replace function private.public_admin_records()
returns table(id text,category text,title text,detail text,fields jsonb)
language plpgsql stable security definer set search_path='' set statement_timeout='4s' as $$
begin
 perform private.public_owner_actor();
 return query
 select p.id::text,'members'::text,coalesce(nullif(s.display_name,''),'Customer'),
  case when coalesce(p.disabled_at,(select restricted_at from private.owner_customer_restrictions where user_id=p.id)) is null then 'Account enabled' else 'Account restricted' end,
  jsonb_build_object('Record ID',p.id,'Country',p.country,'State',p.state,'Created at',p.created_at,
   'Restricted at',coalesce(p.disabled_at,(select restricted_at from private.owner_customer_restrictions where user_id=p.id)),'Role',r.role,'Terms version',p.accepted_version,
   'Phone verified',private.public_phone_verified(p.id),
   'Commercial credits',coalesce((select sum(l.remaining) from commercial_billing.lots l where l.member_id=p.id),0),
   'Commercial cards',(select count(*) from commercial_billing.cards c where c.owner_id=p.id),
   'Open recovery holds',(select count(*) from commercial_billing.recovery_cases c where c.member_id=p.id and c.state='OPEN'))
 from public.profiles p left join private.social_profiles s on s.user_id=p.id left join private.roles r on r.user_id=p.id
 where not exists(select 1 from launch_transition.accounts a where a.user_id=p.id and a.kind in('customer','system'))
 union all
 select d.id::text,'cards',coalesce(d.snapshot->>'name','Player definition'),concat_ws(' · ',upper(d.sport),d.rarity,'Definition'),
  jsonb_build_object('Record ID',d.id,'Sport',d.sport,'Rarity',d.rarity,'Lifetime cap',d.lifetime_cap,
   'Lifetime issued',d.issued,'Historical issued',d.legacy_issued,'Approved',d.approved,'Record type','Definition')
 from commercial_billing.definitions d
 union all
 select c.id::text,'cards',coalesce(d.snapshot->>'name','Issued card'),concat_ws(' · ',upper(d.sport),d.rarity,'#'||c.serial),
  jsonb_build_object('Record ID',c.id,'Definition',c.definition,'Serial',c.serial,'Owner reference',c.owner_id,
   'Pack',c.pack,'Issued at',c.created_at,'Locked',c.locked,'Record type','Commercial issued card')
 from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
 union all
 select p.id::text,'packs',coalesce(p.product->>'name','Commercial pack'),case when p.core_reward_id is not null then 'Free Core reward · permanent allocation' when p.referral_spin_id is not null then 'Free Standard referral reward · permanent allocation' when p.price>0 then 'Paid credits · permanent allocation' else 'Free pack award · permanent allocation' end,
  jsonb_build_object('Record ID',p.id,'Member reference',p.member_id,'Request',p.request,'Price credits',p.price,
   'Card count',(select count(*) from commercial_billing.cards c where c.pack=p.id),'Product card count',p.product->'cards',
   'Created at',p.created_at,'Opened at',p.opened_at,'Policy version',p.policy_version,
   'Referral spin',p.referral_spin_id,'Award reference',p.award_id,'Award reason',(select a.reason from commercial_billing.pack_awards a where a.id=p.award_id))
 from commercial_billing.packs p
 union all
 select r.key,'transactions','Google credit purchase',concat_ws(' · ',r.state,r.order_id),
  jsonb_build_object('Record ID',r.key,'Member reference',r.member_id,'Order reference',r.order_id,'State',r.state,
   'Environment',r.environment,'Gross AUD cents',r.gross_cents,'GST cents',r.tax_cents,
   'Refunded AUD cents',r.refunded_cents,'Credited',r.credited,'Created at',r.created_at,
   'Recovery hold',(select state from commercial_billing.recovery_cases c where c.receipt=r.key))
 from commercial_billing.receipts r;
end$$;
