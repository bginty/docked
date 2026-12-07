-- Postgame details supplement the existing points ledger. The old scorer remains usable.
create table private.gridiron_card_lines (
  season integer not null, week integer not null, player uuid not null,
  source_hash text not null, base_cents integer not null, parts jsonb not null,
  primary key (season,week,player),
  foreign key (season,week,player) references public_gameplay.gridiron_points,
  check (jsonb_typeof(parts)='array' and jsonb_array_length(parts)<=12)
);
alter table private.gridiron_card_lines enable row level security;
revoke all on private.gridiron_card_lines from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create function private.owner_gridiron_finish_cards(run_id uuid,report jsonb,points jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.public_owner_actor(); r private.gridiron_refreshes; answer jsonb;
begin
  select * into strict r from private.gridiron_refreshes where id=run_id and actor=actor_id for update;
  if r.state<>'running' then return jsonb_build_object('state',r.state,'week',r.week); end if;
  -- Existing finish validates the final games, player targets, hash, owner and run lease.
  -- An invalid breakdown rolls back the entire finish, including the original points write.
  answer:=private.owner_gridiron_finish(run_id,report,points);
  if answer->>'state'<>'saved' then return answer; end if;
  if exists (select from jsonb_to_recordset(points) i(base integer,parts jsonb)
    where jsonb_typeof(i.parts) is distinct from 'array' or jsonb_array_length(i.parts)>12
       or i.base<>(select coalesce(sum(p.centipoints),0) from jsonb_to_recordset(i.parts) p(centipoints integer))
       or exists (select from jsonb_to_recordset(i.parts) p(statistic text,quantity integer,centipoints integer)
         where p.statistic is null or p.quantity is null or p.centipoints is null or p.quantity=0
           or p.statistic not in ('passing_yards','passing_touchdowns','interceptions_thrown','passing_two_point_conversions',
             'rushing_yards','rushing_touchdowns','rushing_two_point_conversions','receiving_yards','receptions',
             'receiving_touchdowns','receiving_two_point_conversions','fumbles_lost')
         )
       or jsonb_array_length(i.parts)<>(select count(distinct p.statistic) from jsonb_to_recordset(i.parts) p(statistic text)))
    then raise exception 'Invalid scoring breakdown'; end if;
  insert into private.gridiron_card_lines(season,week,player,source_hash,base_cents,parts)
    select r.season,r.week,i.player,report->>'sourceHash',i.base,i.parts from jsonb_to_recordset(points) i(player uuid,base integer,parts jsonb)
    on conflict(season,week,player) do update set source_hash=excluded.source_hash, base_cents=excluded.base_cents,parts=excluded.parts
    where (gridiron_card_lines.source_hash,gridiron_card_lines.base_cents,gridiron_card_lines.parts)
      is distinct from (excluded.source_hash,excluded.base_cents,excluded.parts);
  return answer;
end $$;

-- Only the caller's eligible, kickoff-locked copy can be inspected. No customer or card IDs are exposed.
create function private.gridiron_card_detail(yr int,wk int,fmt text,slot_id text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=public_gameplay.identity();
begin
  if u is null or launch_transition.identity_allowed(u) is not true or not exists
    (select from public_gameplay.sports where sport='nfl' and visible and play_enabled)
    then raise exception 'Sport unavailable'; end if;
  return (select jsonb_build_object('base',p.base_cents,
    'points',round(p.base_cents::numeric*(s.slot->>'tenths')::int/10)::int,'parts',l.parts,
    'serial',c.serial,'colour',d.snapshot->>'colour','accentColour',d.snapshot->>'accentColour',
    'verifiedJerseyNumber',d.snapshot->'verifiedJerseyNumber')
    from public_gameplay.gridiron_slots s
    left join commercial_billing.cards c on c.id=(s.slot->>'card')::uuid
    left join commercial_billing.definitions d on d.id=c.definition
    left join public_gameplay.gridiron_points p on p.season=s.season and p.week=s.week and p.player=(s.slot->>'player')::uuid
    left join private.gridiron_card_lines l on l.season=p.season and l.week=p.week and l.player=p.player and l.base_cents=p.base_cents
      and l.source_hash=(select q.receipt->>'sourceHash' from private.gridiron_refreshes q
        where q.season=yr and q.week=wk and q.state='saved' order by q.started_at desc limit 1)
    where s.season=yr and s.week=wk and s.mode=fmt and s.member=u and s.slot->>'slot'=slot_id
      and s.locks_at<=statement_timestamp());
end $$;
revoke all on function private.owner_gridiron_finish_cards(uuid,jsonb,jsonb), private.gridiron_card_detail(int,int,text,text)
  from public,anon,authenticated,service_role,docked_beta_app,docked_commercial_app;
grant execute on function private.owner_gridiron_finish_cards(uuid,jsonb,jsonb), private.gridiron_card_detail(int,int,text,text) to docked_app;
