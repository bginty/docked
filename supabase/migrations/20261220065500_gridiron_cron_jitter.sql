-- Allow a small amount of platform timing jitter between five-minute cron ticks.
-- Manual refreshes, failed jobs and active leases retain the full five minutes.
do $migration$
declare
  body text;
  old_clause text := 'if run.started_at>clock_timestamp()-interval ''5 minutes'' then return';
  new_clause text := 'if run.started_at>clock_timestamp()-(case when actor_id is null and run.actor is null and run.state=''saved'' then interval ''4 minutes 30 seconds'' else interval ''5 minutes'' end) then return';
begin
  body:=pg_get_functiondef('private.gridiron_refresh_impl(uuid,integer,integer,text)'::regprocedure);
  if strpos(body,old_clause)=0 then raise exception 'Unexpected refresh cooldown definition'; end if;
  execute replace(body,old_clause,new_clause);
  body:=pg_get_functiondef('gridiron_jobs.claim()'::regprocedure);
  if strpos(body,'then interval ''5 minutes'' else interval ''1 hour'' end')=0 then raise exception 'Unexpected scheduler cadence definition'; end if;
  execute replace(body,'then interval ''5 minutes'' else interval ''1 hour'' end','then interval ''4 minutes 30 seconds'' else interval ''1 hour'' end');
end $migration$;
