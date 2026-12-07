-- Long text belongs to the official post. Existing message IDs keep notifications, moderation and reactions together.
create table private.lounge_company_bodies (
  message_id uuid primary key references private.lounge_messages(id) on delete cascade,
  body text not null check (length(btrim(body))>0)
);
alter table private.lounge_company_bodies enable row level security;
revoke all on private.lounge_company_bodies from public, anon, authenticated, service_role, docked_app;
grant select on private.lounge_company_bodies to docked_app;
create policy visible_company_body on private.lounge_company_bodies for select to docked_app
  using (exists (select from private.lounge_messages m where m.id=message_id and m.important and not m.giveaway and m.removed_at is null));
create index lounge_company_archive on private.lounge_messages(created_at desc,id desc)
  where important and not giveaway and removed_at is null;

create function private.publish_lounge_company(request uuid,content text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; mid uuid; saved text;
begin
  -- This existing publisher requires the owner, MFA, Lounge eligibility and consent.
  result:=private.lounge_community_notice(request,left(btrim(content),240),false);
  mid:=(result->>'id')::uuid;
  insert into private.lounge_company_bodies(message_id,body) values(mid,btrim(content))
    on conflict(message_id) do nothing;
  select body into strict saved from private.lounge_company_bodies where message_id=mid;
  if saved is distinct from btrim(content) then raise exception 'Request conflict'; end if;
  return result;
end $$;
revoke all on function private.publish_lounge_company(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.publish_lounge_company(uuid,text) to docked_app;

create function private.check_lounge_company_reply() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from private.lounge_messages m where m.id=new.reply_to and m.important and not m.giveaway) then
    raise exception 'Company announcements accept reactions only';
  end if;
  return new;
end $$;
revoke all on function private.check_lounge_company_reply() from public,anon,authenticated,service_role,docked_app;
create trigger lounge_company_reaction_only before insert on private.lounge_messages
  for each row when (new.reply_to is not null) execute function private.check_lounge_company_reply();
