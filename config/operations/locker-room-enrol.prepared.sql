-- Execute as one statement in a controlled transaction, with the independently
-- verified, private three-member JSON manifest bound as parameter $1.
-- An unexpected record deliberately raises division_by_zero, undoing all inserts.
with requested as materialized (
 select * from jsonb_to_recordset($1::jsonb) as r(handle text,user_id uuid,profile_id uuid)
), verified as materialized (
 select s.id from requested r join private.social_profiles s on (s.id,s.user_id,s.handle)=(r.profile_id,r.user_id,r.handle)
 join public.profiles p on p.id=s.user_id join auth.users a on a.id=s.user_id
 where s.status='active' and p.disabled_at is null and a.deleted_at is null and a.email_confirmed_at is not null
 and launch_transition.identity_allowed(a.id)
 for share of s,p,a
), guard as materialized (
 select 1 / case when (select count(*) from requested)=3 and (select count(distinct id) from verified)=3
 and (select encode(sha256(convert_to(string_agg(user_id::text||':'||profile_id::text,',' order by user_id),'UTF8')),'hex') from requested)='b2b6481dfe5a5dc01bc13967f076b160b4fae8af5ec03711a727b2543e1e5fbb'
 and not exists(select from private.lounge_members m where m.profile_id not in (select id from verified))
 then 1 else 0 end ok
), enrolled as (
 insert into private.lounge_members(profile_id) select id from verified cross join guard where ok=1
 on conflict(profile_id) do nothing returning profile_id
)
select ok,(select count(*) from verified) verified,(select count(*) from enrolled) newly_enrolled from guard;
