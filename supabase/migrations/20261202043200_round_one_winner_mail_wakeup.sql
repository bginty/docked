-- A pack can be ready while no sign-in or verification emails are queued.
-- Keep the existing signed worker, throttle, queue cleanup and dispatch fence.
do $migration$
declare
  tick regprocedure := to_regprocedure('private.docked_mail_tick()');
  before_sql text;
  after_sql text;
  marker constant text := $$and (state='pending' or (state='authorizing' and lease_until<clock_timestamp()))) then return null; end if;$$;
begin
  -- The signed mail scheduler is provisioned separately on the sending project.
  if tick is null then return; end if;
  if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=tick) is distinct from '95225a3e107a9a9bc8a6f6e44580cdef' then
    raise exception 'Review the current signed mail scheduler before extending its work predicate';
  end if;
  before_sql := pg_get_functiondef(tick);
  after_sql := replace(before_sql,marker,$predicate$and (state='pending' or (state='authorizing' and lease_until<clock_timestamp())))
    and not exists (
      select 1 from private.referral_round_one_awards a
      join private.referral_spins t on t.id=a.spin
      join commercial_billing.packs p on p.id=t.pack and p.referral_spin_id=a.spin
      join auth.users u on u.id=p.member_id
      join public.profiles m on m.id=u.id
      where a.mail_state='pending' and u.email_confirmed_at is not null
        and nullif(u.email,'') is not null and u.deleted_at is null and m.disabled_at is null
        and exists(select 1 from private.referral_policy where enabled)
    ) then return null; end if;$predicate$);
  if after_sql=before_sql then raise exception 'Existing mail readiness check was not found'; end if;
  execute after_sql;
end $migration$;
