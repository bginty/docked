-- Reviewed NFL schedules, as published 11 December 2026 (Sydney).
-- Refresh from the same official NFL week pages before release and after verified reschedules.
-- NULL is an unassigned kickoff, never a placeholder game time. Use a transaction for both clubs.
begin;
set local lock_timeout='2s';
set local statement_timeout='20s';
create temporary table nfl_fixture_import(wk integer,game uuid,away text,home text,kickoff timestamptz) on commit drop;
insert into nfl_fixture_import values
 (14,'ac208212-4feb-11f1-abca-2c54536568a9'::uuid,'MIN','NE','2026-12-11T01:15:00Z'::timestamptz),
 (14,'ac208548-4feb-11f1-abca-2c54536568a9'::uuid,'TB','BAL','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac208883-4feb-11f1-abca-2c54536568a9'::uuid,'NO','CAR','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac208bad-4feb-11f1-abca-2c54536568a9'::uuid,'ATL','CLE','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac208ebc-4feb-11f1-abca-2c54536568a9'::uuid,'TEN','DET','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac2091af-4feb-11f1-abca-2c54536568a9'::uuid,'CHI','MIA','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac2094c8-4feb-11f1-abca-2c54536568a9'::uuid,'DEN','NYJ','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac411814-4feb-11f1-abca-2c54536568a9'::uuid,'IND','PHI','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac4122e2-4feb-11f1-abca-2c54536568a9'::uuid,'HOU','WAS','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac412c64-4feb-11f1-abca-2c54536568a9'::uuid,'KC','CIN','2026-12-13T18:00:00Z'::timestamptz),
 (14,'ac4128a9-4feb-11f1-abca-2c54536568a9'::uuid,'LAC','LV','2026-12-13T21:05:00Z'::timestamptz),
 (14,'ac413167-4feb-11f1-abca-2c54536568a9'::uuid,'NYG','SEA','2026-12-13T21:25:00Z'::timestamptz),
 (14,'ac4134f5-4feb-11f1-abca-2c54536568a9'::uuid,'LAR','SF','2026-12-13T21:25:00Z'::timestamptz),
 (14,'ac41381d-4feb-11f1-abca-2c54536568a9'::uuid,'BUF','GB','2026-12-14T01:20:00Z'::timestamptz),
 (14,'ac413b2b-4feb-11f1-abca-2c54536568a9'::uuid,'PIT','JAX','2026-12-15T01:15:00Z'::timestamptz),
 (15,'ac413e34-4feb-11f1-abca-2c54536568a9'::uuid,'SF','LAC','2026-12-18T01:15:00Z'::timestamptz),
 (15,'ac414151-4feb-11f1-abca-2c54536568a9'::uuid,'SEA','PHI','2026-12-19T22:00:00Z'::timestamptz),
 (15,'ac603d57-4feb-11f1-abca-2c54536568a9'::uuid,'CHI','BUF','2026-12-20T01:20:00Z'::timestamptz),
 (15,'ac6046a8-4feb-11f1-abca-2c54536568a9'::uuid,'CIN','CAR','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac604a6e-4feb-11f1-abca-2c54536568a9'::uuid,'MIA','GB','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac604e37-4feb-11f1-abca-2c54536568a9'::uuid,'JAX','HOU','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac6051b9-4feb-11f1-abca-2c54536568a9'::uuid,'CLE','NYG','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac60550d-4feb-11f1-abca-2c54536568a9'::uuid,'BAL','PIT','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac60584b-4feb-11f1-abca-2c54536568a9'::uuid,'NO','TB','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac605b63-4feb-11f1-abca-2c54536568a9'::uuid,'IND','TEN','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac605e66-4feb-11f1-abca-2c54536568a9'::uuid,'ATL','WAS','2026-12-20T18:00:00Z'::timestamptz),
 (15,'ac60617b-4feb-11f1-abca-2c54536568a9'::uuid,'NYJ','ARI','2026-12-20T21:05:00Z'::timestamptz),
 (15,'ac7f5336-4feb-11f1-abca-2c54536568a9'::uuid,'DAL','LAR','2026-12-20T21:25:00Z'::timestamptz),
 (15,'ac7f60fe-4feb-11f1-abca-2c54536568a9'::uuid,'DEN','LV','2026-12-20T21:25:00Z'::timestamptz),
 (15,'ac7f6703-4feb-11f1-abca-2c54536568a9'::uuid,'DET','MIN','2026-12-21T01:20:00Z'::timestamptz),
 (15,'ac7f6aff-4feb-11f1-abca-2c54536568a9'::uuid,'NE','KC','2026-12-22T01:15:00Z'::timestamptz),
 (16,'ac7f6e6e-4feb-11f1-abca-2c54536568a9'::uuid,'HOU','PHI','2026-12-25T01:15:00Z'::timestamptz),
 (16,'ac7f71a4-4feb-11f1-abca-2c54536568a9'::uuid,'GB','CHI','2026-12-25T18:00:00Z'::timestamptz),
 (16,'ac7f74ca-4feb-11f1-abca-2c54536568a9'::uuid,'BUF','DEN','2026-12-25T21:30:00Z'::timestamptz),
 (16,'ac7f77ed-4feb-11f1-abca-2c54536568a9'::uuid,'LAR','SEA','2026-12-26T01:15:00Z'::timestamptz),
 (16,'ac9e36ff-4feb-11f1-abca-2c54536568a9'::uuid,'CLE','BAL','2026-12-27T18:00:00Z'::timestamptz),
 (16,'ac9e3acb-4feb-11f1-abca-2c54536568a9'::uuid,'LAC','MIA','2026-12-27T18:00:00Z'::timestamptz),
 (16,'ac9e3e14-4feb-11f1-abca-2c54536568a9'::uuid,'ARI','NO','2026-12-27T18:00:00Z'::timestamptz),
 (16,'ac9e4134-4feb-11f1-abca-2c54536568a9'::uuid,'NE','NYJ','2026-12-27T18:00:00Z'::timestamptz),
 (16,'ac9e442c-4feb-11f1-abca-2c54536568a9'::uuid,'TEN','LV','2026-12-27T21:05:00Z'::timestamptz),
 (16,'ac9e473f-4feb-11f1-abca-2c54536568a9'::uuid,'SF','KC','2026-12-27T21:25:00Z'::timestamptz),
 (16,'ac9e4a3a-4feb-11f1-abca-2c54536568a9'::uuid,'JAX','DAL','2026-12-28T01:20:00Z'::timestamptz),
 (16,'ac9e4d51-4feb-11f1-abca-2c54536568a9'::uuid,'NYG','DET','2026-12-29T01:15:00Z'::timestamptz),
 (16,'ac7f7b15-4feb-11f1-abca-2c54536568a9'::uuid,'TB','ATL',null::timestamptz),
 (16,'ac7f7ddf-4feb-11f1-abca-2c54536568a9'::uuid,'CIN','IND',null::timestamptz),
 (16,'ac9e2a00-4feb-11f1-abca-2c54536568a9'::uuid,'WAS','MIN',null::timestamptz),
 (16,'ac9e330f-4feb-11f1-abca-2c54536568a9'::uuid,'CAR','PIT',null::timestamptz),
 (17,'acc1d288-4feb-11f1-abca-2c54536568a9'::uuid,'BAL','CIN','2027-01-01T01:15:00Z'::timestamptz),
 (17,'acc1e9f7-4feb-11f1-abca-2c54536568a9'::uuid,'NO','ATL','2027-01-03T18:00:00Z'::timestamptz),
 (17,'acc1ed66-4feb-11f1-abca-2c54536568a9'::uuid,'SEA','CAR','2027-01-03T18:00:00Z'::timestamptz),
 (17,'acc1f09a-4feb-11f1-abca-2c54536568a9'::uuid,'IND','CLE','2027-01-03T18:00:00Z'::timestamptz),
 (17,'acc1f3c0-4feb-11f1-abca-2c54536568a9'::uuid,'NYG','DAL','2027-01-03T18:00:00Z'::timestamptz),
 (17,'acc1f6d4-4feb-11f1-abca-2c54536568a9'::uuid,'BUF','MIA','2027-01-03T18:00:00Z'::timestamptz),
 (17,'ace0969b-4feb-11f1-abca-2c54536568a9'::uuid,'MIN','NYJ','2027-01-03T18:00:00Z'::timestamptz),
 (17,'ace0a08e-4feb-11f1-abca-2c54536568a9'::uuid,'PIT','TEN','2027-01-03T18:00:00Z'::timestamptz),
 (17,'ace0a457-4feb-11f1-abca-2c54536568a9'::uuid,'LV','ARI','2027-01-03T21:05:00Z'::timestamptz),
 (17,'ace0a7e7-4feb-11f1-abca-2c54536568a9'::uuid,'DET','CHI','2027-01-03T21:25:00Z'::timestamptz),
 (17,'ace0ab32-4feb-11f1-abca-2c54536568a9'::uuid,'PHI','SF','2027-01-04T01:20:00Z'::timestamptz),
 (17,'ace0ae7b-4feb-11f1-abca-2c54536568a9'::uuid,'HOU','GB','2027-01-05T01:15:00Z'::timestamptz),
 (17,'acc1dc59-4feb-11f1-abca-2c54536568a9'::uuid,'WAS','JAX',null::timestamptz),
 (17,'acc1e08e-4feb-11f1-abca-2c54536568a9'::uuid,'KC','LAC',null::timestamptz),
 (17,'acc1e3de-4feb-11f1-abca-2c54536568a9'::uuid,'DEN','NE',null::timestamptz),
 (17,'acc1e702-4feb-11f1-abca-2c54536568a9'::uuid,'LAR','TB',null::timestamptz),
 (18,'ace0b1ad-4feb-11f1-abca-2c54536568a9'::uuid,'SF','ARI',null::timestamptz),
 (18,'ace0b48a-4feb-11f1-abca-2c54536568a9'::uuid,'PIT','BAL',null::timestamptz),
 (18,'ace0b74f-4feb-11f1-abca-2c54536568a9'::uuid,'NYJ','BUF',null::timestamptz),
 (18,'ace0ba82-4feb-11f1-abca-2c54536568a9'::uuid,'ATL','CAR',null::timestamptz),
 (18,'acff782d-4feb-11f1-abca-2c54536568a9'::uuid,'CLE','CIN',null::timestamptz),
 (18,'acff8054-4feb-11f1-abca-2c54536568a9'::uuid,'LAC','DEN',null::timestamptz),
 (18,'acff837c-4feb-11f1-abca-2c54536568a9'::uuid,'DET','GB',null::timestamptz),
 (18,'acff8654-4feb-11f1-abca-2c54536568a9'::uuid,'TEN','HOU',null::timestamptz),
 (18,'acff8914-4feb-11f1-abca-2c54536568a9'::uuid,'JAX','IND',null::timestamptz),
 (18,'acff8bba-4feb-11f1-abca-2c54536568a9'::uuid,'LV','KC',null::timestamptz),
 (18,'acff8e70-4feb-11f1-abca-2c54536568a9'::uuid,'SEA','LAR',null::timestamptz),
 (18,'acff9123-4feb-11f1-abca-2c54536568a9'::uuid,'CHI','MIN',null::timestamptz),
 (18,'acff93c4-4feb-11f1-abca-2c54536568a9'::uuid,'MIA','NE',null::timestamptz),
 (18,'acff9659-4feb-11f1-abca-2c54536568a9'::uuid,'TB','NO',null::timestamptz),
 (18,'ad1f1cde-4feb-11f1-abca-2c54536568a9'::uuid,'PHI','NYG',null::timestamptz),
 (18,'ad1f2595-4feb-11f1-abca-2c54536568a9'::uuid,'DAL','WAS',null::timestamptz);
do $$
begin
 perform 1 from public_gameplay.gridiron_weeks where season=2026 and week between 14 and 18 order by week for update;
 if (select count(*) from public_gameplay.gridiron_weeks where season=2026 and week between 14 and 18 and published)<>5
   then raise exception 'Unexpected season schedule'; end if;
 -- If every game has a time, the first of them is authoritative. With TBD games,
 -- only move an unstarted opener earlier; a later known game does not establish a new opener.
 with first_games as (
   select wk,min(kickoff) first_game,count(kickoff)=count(*) complete from nfl_fixture_import group by wk
 )
 update public_gameplay.gridiron_weeks w set locks_at=f.first_game from first_games f
 where w.season=2026 and w.week=f.wk and not w.finalised and w.locks_at>clock_timestamp()
   and f.first_game>clock_timestamp() and (f.complete or f.first_game<w.locks_at) and f.first_game<>w.locks_at;
 if exists(select from nfl_fixture_import g join public_gameplay.gridiron_weeks w on w.season=2026 and w.week=g.wk
   where not w.finalised group by w.week,w.locks_at having min(g.kickoff)<w.locks_at or (count(g.kickoff)=count(*) and min(g.kickoff)<>w.locks_at))
   then raise exception 'Review changed round opener'; end if;
end $$;
insert into private.gridiron_club_kickoffs as existing(season,week,club,game_id,kickoff,source_url)
select 2026,wk,t.club,game,kickoff,'https://www.nfl.com/schedules/2026/by-week/week-'||wk
 from nfl_fixture_import cross join lateral (values(away),(home)) t(club)
on conflict(season,week,club) do update set kickoff=excluded.kickoff,checked_at=clock_timestamp()
 where existing.game_id=excluded.game_id and existing.kickoff is distinct from excluded.kickoff
 and (existing.kickoff is null or existing.kickoff>clock_timestamp()) and excluded.kickoff>clock_timestamp();
do $$begin
 if exists(select from nfl_fixture_import f cross join lateral (values(f.home),(f.away)) t(club)
   left join private.gridiron_club_kickoffs k on k.season=2026 and k.week=f.wk and k.club=t.club
   where k.game_id is distinct from f.game or k.kickoff is distinct from f.kickoff)
 then raise exception 'Review schedule conflict before activating rolling locks'; end if;
end $$;
-- Pin verified identities. A later transfer must never move a started player's lock.
insert into private.gridiron_round_clubs(season,week,player,club)
select 2026,w.week,n.player_id::uuid,case n.team when 'LA' then 'LAR' when 'AZ' then 'ARI' else n.team end
from nfl_roster.current_evidence n cross join generate_series(14,18) w(week)
where n.identity_verified and n.team is not null and n.player_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
on conflict do nothing;
update public_gameplay.gridiron_weeks set rolling_lock=true
 where season=2026 and week between 14 and 18 and published and not finalised and not rolling_lock;
commit;
