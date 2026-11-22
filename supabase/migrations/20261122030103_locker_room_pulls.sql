-- Only a qualifying committed receipt can enter this independent Lounge queue.
alter table private.lounge_members add column admitted_at timestamptz not null default clock_timestamp();
alter table private.lounge_messages add column announcement boolean not null default false, add column identify_sharer boolean not null default false;
create table private.lounge_pulls (
 copy_id uuid primary key, author uuid not null references private.lounge_members, snapshot jsonb not null, named boolean not null,
 received_at timestamptz not null default now(), completed_at timestamptz
);
alter table private.lounge_pulls enable row level security;
create index lounge_pull_pending on private.lounge_pulls(received_at) where completed_at is null;

create function private.record_lounge_reveal(pack_id uuid,copy_id uuid,art jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.lounge_actor(true); pref private.lounge_preferences; candidate record;
begin
 if actor is null then return;end if;
 select * into pref from private.lounge_preferences p where p.profile_id=actor for share;
 if not found or pref.guidelines<>'locker-room-v1' or pref.announcement='off' then return;end if;
 select c.id,d.rarity,d.sport,d.player_id from commercial_billing.cards c
 join commercial_billing.definitions d on d.id=c.definition join commercial_billing.packs p on p.id=c.pack
 join private.lounge_members lm on lm.profile_id=actor
 where c.id=copy_id and c.owner_id=auth.uid() and p.member_id=auth.uid() and p.id=pack_id
 and p.opened_at>=lm.admitted_at and p.award_id is null and p.price>0
 and d.rarity in ('LEGENDARY','ICON') and d.sport in ('nfl','afl','nrl')
 and jsonb_array_length(p.funding)>0 and not exists(
   select from jsonb_array_elements(p.funding) f left join commercial_billing.receipts r on r.key=f->>'receipt'
   where r.key is null or r.environment<>'commercial' or r.state<>'PURCHASED' or not r.money_recorded or r.refunded_cents<>0)
 into candidate;
 if not found then return;end if;
 if art->>'id' is distinct from candidate.id::text or art->>'tier' is distinct from candidate.rarity
 or art->>'sport' is distinct from candidate.sport or art->>'player_id' is distinct from candidate.player_id::text then raise exception 'Invalid card projection';end if;
 insert into private.lounge_pulls(copy_id,author,snapshot,named) values(candidate.id,actor,art,pref.announcement='named') on conflict do nothing;
 if found then perform realtime.send('{}'::jsonb,'changed','lounge:main',true); end if;
end $$;

create function private.deliver_lounge_pulls() returns void language plpgsql security definer set search_path='' as $$
declare item record; current_pref text;
begin
 if private.lounge_actor(false) is null then return;end if;
 for item in select * from private.lounge_pulls where completed_at is null order by received_at limit 10 for update skip locked loop
 select p.announcement into current_pref from private.lounge_preferences p join private.lounge_members m on m.profile_id=p.profile_id
 join private.social_profiles sp on sp.id=p.profile_id
 where p.profile_id=item.author and sp.status='active' and not m.suspended and not m.banned
 and (m.muted_until is null or m.muted_until<=now()) and launch_transition.identity_allowed(sp.user_id) for share of p;
 if current_pref in ('named','anonymous') then
 insert into private.lounge_messages(channel,author_id,request_id,body,card,announcement,identify_sharer)
 values('main',item.author,gen_random_uuid(),case when item.snapshot->>'tier'='ICON' then 'Icon pull! A Docked member revealed a 1-of-1 Icon.' else 'Legendary pull! A Docked member revealed a Legendary card.' end,
 item.snapshot,true,item.named and current_pref='named');
 end if;
 update private.lounge_pulls set completed_at=clock_timestamp() where copy_id=item.copy_id;
 end loop;
end $$;
revoke all on function private.record_lounge_reveal(uuid,uuid,jsonb),private.deliver_lounge_pulls() from public;
grant execute on function private.record_lounge_reveal(uuid,uuid,jsonb),private.deliver_lounge_pulls() to docked_app;
create function private.lounge_pull_visibility(author uuid) returns text language sql stable security definer set search_path='' as $$
 select p.announcement from private.lounge_preferences p where p.profile_id=author and private.lounge_actor(false) is not null
$$;
revoke all on function private.lounge_pull_visibility(uuid) from public;
grant execute on function private.lounge_pull_visibility(uuid) to docked_app;
create policy lounge_pull_visibility on private.lounge_messages as restrictive for select to docked_app
 using(not announcement or private.lounge_pull_visibility(author_id) in ('named','anonymous'));
