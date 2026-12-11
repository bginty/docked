alter table private.lounge_direct_messages add column seen_at timestamptz;

-- Only the recipient can acknowledge the exact messages displayed in a permitted conversation.
create function private.mark_lounge_direct_seen(peer uuid, message_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.lounge_actor(false);
begin
  if actor is null or not coalesce(private.direct_chat_peer(peer), false) then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;
  if message_ids is null or cardinality(message_ids) not between 1 and 40
    or array_ndims(message_ids) <> 1 or array_position(message_ids, null::uuid) is not null then
    raise exception 'Invalid message batch' using errcode = '22023';
  end if;
  update private.lounge_direct_messages
     set seen_at = statement_timestamp()
   where id = any(message_ids) and recipient = actor and sender = peer and seen_at is null;
end;
$$;
revoke all on function private.mark_lounge_direct_seen(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.mark_lounge_direct_seen(uuid,uuid[]) to docked_app;
