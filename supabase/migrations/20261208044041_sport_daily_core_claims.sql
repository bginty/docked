-- Keep the previous account-wide API available for installed clients.
create index core_reward_latest_by_sport
  on commercial_billing.core_rewards(member_id, sport, created_at desc, id desc)
  where origin in ('daily', 'weekly');

create function commercial_billing.rolling_core_status(p_member uuid, p_sport text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare last_claim commercial_billing.core_rewards; next_at timestamptz;
begin
  if p_sport is null or p_sport not in ('nfl','afl','nrl') or
     commercial_billing.reward_member(p_member) is not true then
    raise exception 'Reward eligibility required';
  end if;
  select * into last_claim from commercial_billing.core_rewards
    where member_id=p_member and sport=p_sport and origin in ('daily','weekly')
    order by created_at desc,id desc limit 1;
  next_at:=last_claim.created_at + interval '24 hours';
  return jsonb_build_object('member',p_member,'packId',last_claim.id,'sport',p_sport,
    'serverTime',statement_timestamp(),'nextAt',next_at,
    'canClaim',next_at is null or statement_timestamp()>=next_at,
    'enabled',(select rolling_core_enabled and issuance_enabled from commercial_billing.control where id),
    'opened',exists(select 1 from commercial_billing.packs where id=last_claim.id and opened_at is not null));
end $$;

create function commercial_billing.claim_sport_rolling_core(p_member uuid,p_sport text,p_previous uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare previous_key text:=coalesce(p_previous::text,'first');
        claim_key_value text:='rolling:'||p_sport||':'||previous_key;
        saved uuid; status jsonb; ctl commercial_billing.control;
begin
  -- Both API generations acquire the same lock before issuing any cards.
  perform pg_advisory_xact_lock(hashtextextended('rolling-core:'||p_member::text,0));
  select * into strict ctl from commercial_billing.lock_control();
  status:=commercial_billing.rolling_core_status(p_member,p_sport);
  select id into saved from commercial_billing.core_rewards
    where member_id=p_member and sport=p_sport and origin='daily'
      and claim_key=claim_key_value;
  if found then return saved; end if;
  if not ctl.rolling_core_enabled or not ctl.issuance_enabled then raise exception 'Daily packs are paused'; end if;
  if (status->>'packId')::uuid is distinct from p_previous then raise exception 'Daily claim changed'; end if;
  if (status->>'canClaim')::boolean is not true then raise exception 'Daily pack not due'; end if;
  return commercial_billing.issue_core_reward(p_member,p_sport,3,'daily',claim_key_value);
end $$;

revoke all on function commercial_billing.rolling_core_status(uuid,text),
  commercial_billing.claim_sport_rolling_core(uuid,text,uuid)
  from public,anon,authenticated,service_role,docked_app,docked_beta_app;
grant execute on function commercial_billing.rolling_core_status(uuid,text),
  commercial_billing.claim_sport_rolling_core(uuid,text,uuid) to docked_commercial_app;
