-- Only future Core schedules inherit this revision. Keep published and historical terms intact.
insert into sports_feed.australian_prize_rules(version,sport,configuration)
select 'core-only-weekly-2027-v2-'||sport,sport,jsonb_build_object(
  'version','core-only-weekly-2027-v2-'||sport,'sport',sport,'mode','CORE_ONLY',
  'scope','weekly','active',false,'tiePolicy',null,'season','2027',
  'items',(select jsonb_agg(jsonb_build_object(
    'from',lo,'to',hi,'type','pack','amount',qty,
    'productVersion','standard-9-'||sport||'-real-roster-beta-v1',
    'description','Standard 9-card pack') order by lo)
    from (values(1,1,3),(2,2,2),(3,10,1)) awards(lo,hi,qty)))
from (values('afl'),('nrl')) leagues(sport);

do $migration$
declare
  body text := pg_get_functiondef('sports_feed.inherit_australian_prize_rules()'::regprocedure);
begin
  if strpos(body,'core-only-weekly-2027-v1-')=0 then raise exception 'Unexpected Core schedule inheritance'; end if;
  execute replace(body,'core-only-weekly-2027-v1-','core-only-weekly-2027-v2-');
end $migration$;
