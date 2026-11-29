-- Listing conversations are visible only to the two participants. No changes to existing listings.
create table commercial_billing.market_conversations (
  id uuid primary key default gen_random_uuid(),
  listing uuid not null references commercial_billing.listings,
  buyer uuid not null references public.profiles(id) on delete cascade,
  seller uuid not null references public.profiles(id) on delete cascade, check (buyer<>seller),
  created_at timestamptz not null default now(), unique(listing,buyer)
);
create index market_conversations_seller on commercial_billing.market_conversations(seller,created_at);
create table commercial_billing.market_messages (
  id uuid primary key default gen_random_uuid(), room uuid not null references commercial_billing.market_conversations on delete cascade,
  author uuid not null, request_id uuid not null, unique(author,request_id),
  kind text not null check(kind in ('message','price','withdraw')), body text, price integer,
  asking integer, revision integer, created_at timestamptz not null default clock_timestamp(),
  check(case kind when 'message' then body is not null and length(trim(body)) between 1 and 500
       and price is null and asking is null and revision is null
    when 'price' then body is null and price is not null and asking is not null and revision is not null
       and price between 1 and 1000000000 and asking>price and revision>0
    else body is null and price is null and asking is null and revision is null end)
);
create index market_messages_room on commercial_billing.market_messages(room,created_at desc,id desc);

create function commercial_billing.chat_pair(b uuid,s uuid,writing boolean) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() in (b,s) and private.active_member_session()
 and exists(select 1 from private.social_profiles a,private.social_profiles z
   where a.user_id=b and z.user_id=s and a.status='active' and z.status='active'
   and not exists(select 1 from private.social_blocks k where (k.actor_id,k.target_id) in ((a.id,z.id),(z.id,a.id)))
   and not exists(select 1 from private.lounge_members m where m.profile_id in(a.id,z.id)
     and (m.banned or m.suspended or (writing and m.muted_until>clock_timestamp()
       and m.profile_id=case when auth.uid()=b then a.id else z.id end))))
$$;
alter table commercial_billing.market_conversations enable row level security;
alter table commercial_billing.market_messages enable row level security;
revoke all on commercial_billing.market_conversations,commercial_billing.market_messages from public,anon,authenticated,service_role,docked_app,docked_commercial_app;
grant select,insert(listing,buyer,seller) on commercial_billing.market_conversations to docked_commercial_app;
grant select,insert(room,author,request_id,kind,body,price,asking,revision) on commercial_billing.market_messages to docked_commercial_app;
create policy conversation_members on commercial_billing.market_conversations for select to docked_commercial_app
 using(commercial_billing.chat_pair(buyer,seller,false));
create policy start_conversation on commercial_billing.market_conversations for insert to docked_commercial_app
 with check(buyer=auth.uid() and commercial_billing.chat_pair(buyer,seller,true)
   and exists(select 1 from commercial_billing.listings l where l.id=listing and l.seller=market_conversations.seller and l.state='OPEN'));
create policy read_conversation_messages on commercial_billing.market_messages for select to docked_commercial_app
 using(exists(select 1 from commercial_billing.market_conversations c where c.id=room));
create policy post_conversation_messages on commercial_billing.market_messages for insert to docked_commercial_app
 with check(author=auth.uid() and exists(select 1 from commercial_billing.market_conversations c
   join commercial_billing.listings l on l.id=c.listing where c.id=room and l.state='OPEN'
   and commercial_billing.chat_pair(c.buyer,c.seller,true)
   and (kind='message' or (c.seller=author and (kind='withdraw' or (l.price=asking and l.revision=market_messages.revision))))));

-- Only the reported message is copied to the existing private moderation queue.
create function commercial_billing.market_message_safety(msg uuid, decision text, reason_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r record; reporter uuid; subject uuid;
begin
 select m.author,m.body,m.kind,m.price,c.buyer,c.seller into strict r from commercial_billing.market_messages m
 join commercial_billing.market_conversations c on c.id=m.room where m.id=msg and m.author<>auth.uid()
 and commercial_billing.chat_pair(c.buyer,c.seller,false);
 select id into strict reporter from private.social_profiles where user_id=auth.uid();
 select id into strict subject from private.social_profiles where user_id=r.author;
 if decision='block' then
   insert into private.social_blocks(actor_id,target_id) values(reporter,subject) on conflict do nothing;
 elsif decision='report' and reason_code in ('spam','scam','harassment','privacy','other') then
   insert into private.social_reports(reporter_id,target_type,target_id,reason,details)
   values(reporter,'profile',subject,reason_code,left('Marketplace message '||msg||' — '||coalesce(r.body,r.kind||' '||coalesce(r.price::text,'')),1000))
   on conflict(reporter_id,target_type,target_id) do nothing;
 else raise exception 'Invalid safety action'; end if;
 return found;
end $$;
revoke all on function commercial_billing.chat_pair(uuid,uuid,boolean),commercial_billing.market_message_safety(uuid,text,text) from public,anon,authenticated,service_role,docked_app;
grant execute on function commercial_billing.chat_pair(uuid,uuid,boolean),commercial_billing.market_message_safety(uuid,text,text) to docked_commercial_app;

create function commercial_billing.market_correspondent(thread uuid) returns text
language sql stable security definer set search_path='' as $$
 select p.handle from commercial_billing.market_conversations c join private.social_profiles p
 on p.user_id=case when c.seller=auth.uid() then c.buyer else c.seller end
 where c.id=thread and commercial_billing.chat_pair(c.buyer,c.seller,false)
$$;
revoke all on function commercial_billing.market_correspondent(uuid) from public,anon,authenticated,service_role,docked_app;
grant execute on function commercial_billing.market_correspondent(uuid) to docked_commercial_app;
