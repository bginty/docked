-- A member submission must wake the sender even when authentication mail is idle.
do $migration$
declare
  tick regprocedure := to_regprocedure('private.docked_mail_tick()');
  current_sql text;
  marker constant text := $match$and exists(select 1 from private.referral_policy where enabled)
    ) then return null; end if;$match$;
begin
  if tick is null then return; end if;
  if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=tick) is distinct from '78c548ae2df70052bc8a80f5b3deb418' then
    raise exception 'Mail scheduler has changed since review';
  end if;
  current_sql := replace(pg_get_functiondef(tick),chr(13),'');
  if strpos(current_sql,marker)=0 then raise exception 'Expected scheduler readiness check is missing'; end if;
  execute replace(current_sql,marker,$replacement$and exists(select 1 from private.referral_policy where enabled)
    )
    and not exists(select 1 from commercial_billing.withdrawal_evidence where notice_job is null)
    then return null; end if;$replacement$);
end $migration$;
