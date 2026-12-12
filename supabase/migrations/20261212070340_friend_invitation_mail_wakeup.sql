-- Wake the existing signed mail worker when a referral invitation is the only queued item.
-- This leaves its schedule, throttle, signature, transport and other mail queues intact.
do $migration$
declare
  installed text;
  anchor constant text := 'and not exists(select 1 from commercial_billing.payout_mail where job is null)';
  invitation_check constant text := 'and not exists(select 1 from private.friend_mail_invites where state=''queued'' and expires_at>now() and private.friend_packs_open())';
begin
  if to_regprocedure('private.docked_mail_tick()') is null then
    return; -- The managed mail scheduler is installed separately in email-enabled environments.
  end if;
  select pg_get_functiondef('private.docked_mail_tick()'::regprocedure) into installed;
  if strpos(installed, invitation_check)>0 then return; end if;
  if array_length(string_to_array(installed,anchor),1)<>2 then
    raise exception 'Review the installed mail scheduler before extending its queue check';
  end if;
  execute replace(installed,anchor,anchor||chr(10)||'    '||invitation_check);
end $migration$;
