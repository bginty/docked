-- psql -v ON_ERROR_STOP=1 -v opens_at=<published ISO timestamp with offset>
-- Creates the approved future period only. Run after migrations, rules and hosted acceptance.
\set ON_ERROR_STOP on
begin;
lock table private.referral_campaigns in share row exclusive mode;
do $$ begin
 if not exists(select from private.referral_policy where singleton and not enabled and weights=array[5,3,1] for share)
 then raise exception 'Expected closed Standard referral policy'; end if;
 if to_regprocedure('commercial_billing.reserve_round_one_award(uuid,text,text)') is null
 or to_regprocedure('public.docked_round_one_mail(text,uuid)') is null then raise exception 'Round 1 delivery is missing'; end if;
end $$;
create temporary table round_one_opening (stamp timestamptz not null check(isfinite(stamp) and stamp>statement_timestamp())) on commit drop;
insert into round_one_opening values (case when :'opens_at' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$' then :'opens_at'::timestamptz end);
insert into private.referral_campaigns(version,published_at,opens_at,closes_at,states,qualification_limit,rules_path)
 select 'round-one-2027',statement_timestamp(),stamp,timestamptz '2027-03-22 00:00:00+11',array['NSW','VIC','QLD','TAS'],100,'/rewards/round-one-2027'
 from round_one_opening on conflict(version) do nothing;
do $$ begin
 if not exists(select from private.referral_campaigns c join round_one_opening o on c.opens_at=o.stamp
 where c.version='round-one-2027' and c.qualified_count=0 and c.qualification_limit=100 and c.closes_at=timestamptz '2027-03-21 13:00:00Z'
 and c.states @> array['NSW','VIC','QLD','TAS'] and cardinality(c.states)=4 and c.rules_path='/rewards/round-one-2027')
 then raise exception 'Existing Round 1 terms differ'; end if;
end $$;
commit;
