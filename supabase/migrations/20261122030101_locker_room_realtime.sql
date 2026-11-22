-- Broadcast invalidation only. Content, card snapshots and actor IDs stay behind the authorised read.
create function private.can_receive_lounge_signal() returns boolean language sql stable security definer set search_path='' as $$
 select private.lounge_actor(false) is not null
$$;
revoke all on function private.can_receive_lounge_signal() from public;
grant execute on function private.can_receive_lounge_signal() to authenticated;
create policy lounge_receive on realtime.messages for select to authenticated using (
 extension='broadcast' and realtime.topic() in ('lounge:main','lounge:nfl','lounge:afl','lounge:nrl')
 and private.can_receive_lounge_signal()
);
create policy lounge_private_receive on realtime.messages as restrictive for select to authenticated using (
 realtime.topic() not like 'lounge:%' or (extension='broadcast' and private.can_receive_lounge_signal())
);
create policy lounge_no_client_publish on realtime.messages as restrictive for insert to authenticated with check (
 realtime.topic() not like 'lounge:%'
);

create function private.lounge_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare ch text;
begin
 if tg_table_name='lounge_messages' then ch:=new.channel;
 else
 select channel into ch from private.lounge_messages where id=case when tg_op='DELETE' then old.message_id else new.message_id end;
 end if;
 if ch is not null then perform realtime.send('{}'::jsonb,'changed','lounge:'||ch,true); end if;
 return null;
end $$;
revoke all on function private.lounge_changed() from public;
create trigger lounge_message_signal after insert or update of removed_at on private.lounge_messages for each row execute function private.lounge_changed();
create trigger lounge_reaction_signal after insert or delete on private.lounge_reactions for each row execute function private.lounge_changed();
