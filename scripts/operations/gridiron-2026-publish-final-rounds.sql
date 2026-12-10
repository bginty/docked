-- Operational activation, after the carry migration. At rollout validate the NFL
-- schedule again. Week 18's opening window is fixed even though team assignments are TBD.
-- https://www.nfl.com/schedules/2026/by-week/week-16 (also week-17 and week-18)
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $$
declare
  w integer;
  actual timestamptz;
  first_kickoffs timestamptz[] := array['2026-12-25 01:15Z','2027-01-01 01:15Z','2027-01-09 18:00Z']::timestamptz[];
begin
  for w in 16..18 loop
    select locks_at into strict actual from public_gameplay.gridiron_weeks where season=2026 and week=w for update;
    if actual<>first_kickoffs[w-15] then
      if w<>18 or actual<>'2027-01-10 18:00Z'::timestamptz or exists(select from public_gameplay.gridiron_weeks
          where season=2026 and week=w and (published or finalised)) or exists(select from public_gameplay.gridiron_entries
          where season=2026 and week=w) then raise exception 'Review changed Round % schedule before publishing',w; end if;
      update public_gameplay.gridiron_weeks set locks_at=first_kickoffs[w-15] where season=2026 and week=w;
    end if;
    if not exists(select from public_gameplay.gridiron_weeks where season=2026 and week=w and (published or locks_at>clock_timestamp()))
      then raise exception 'Cannot publish past Round %',w; end if;
  end loop;
  for w in 14..18 loop
    update public_gameplay.gridiron_weeks set published=true,carry_teams=true
      where season=2026 and week=w and (w>=16 or published) and not finalised
        and locks_at>clock_timestamp() and (not carry_teams or not published);
  end loop;
end $$;
commit;
