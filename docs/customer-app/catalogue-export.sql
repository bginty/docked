-- Read-only inventory. Each row is one real player ID within its sport.
-- The internal basketball registry is included for this operational report.
with defs as (
 select sport,player_id::text as id,(array_agg(snapshot order by id))[1] j,
 bool_or(approved) approved,bool_or(approved and issued<lifetime_cap) capacity
 from commercial_billing.definitions where sport in ('afl','nrl','nfl','basketball','nba') group by sport,player_id
), identities as (
 select sport,id,identity j from credits_sandbox.permanent_players where sport='nfl' and asset_kind='player'
 union all select case when identity->>'sport'='basketball' then 'nba' else identity->>'sport' end,
 coalesce(identity#>>'{rosterBeta,canonicalPlayerId}', identity->>'fixturePlayerId',id),identity from credits_sandbox.nba_fixture_players
 where identity->>'synthetic'='false' and identity->>'sport' in ('afl','nrl','basketball')
), all_keys as (
 select sport,id from defs union select sport,id from identities union select sport,player_id::text from commercial_billing.roster_candidates
), catalogue as (
 select k.sport,k.id,
 coalesce(d.j->>'name',c.candidate#>>'{snapshot,name}',i.j->>'name') as name,
 coalesce(r.club_name,d.j->>'team',c.candidate#>>'{snapshot,team}',i.j->>'currentTeam') as team,
 coalesce(d.j->>'position',c.candidate#>>'{snapshot,position}',i.j->>'position') as pos,
 coalesce(d.j->'eligiblePositions',c.candidate->'eligiblePositions',i.j->'eligiblePositions') as elig,
 coalesce(r.registration,d.j->>'status',c.candidate#>>'{snapshot,status}',i.j->>'status') as status,
 case when k.sport='nba' then 'Hidden / internal catalogue' when d.id is null then 'Registry only' when not d.approved then 'Unapproved definitions'
 when not commercial_billing.roster_can_issue(d.sport,d.id::uuid) then 'Roster excluded'
 when not d.capacity then 'Supply exhausted' when not coalesce((select issuance_enabled from commercial_billing.control where id),false) then 'Issuance paused' else 'Eligible for new issuance' end as availability,
 coalesce(d.j->>'providerId',c.candidate->>'providerId',i.j->>'providerId') as provider_id,
 case when d.id is not null then 'Commercial definition' when c.player_id is not null then 'Roster candidate' else 'Internal registry' end as origin,
 i.j->>'name' as reg_name,i.j->>'position' as reg_position,i.j->>'currentTeam' as reg_team,
 e.team as obs_team,e.position as obs_pos,e.status as obs_status,e.checked_at::date::text as observed,
 d.j->>'team' as card_team,
 coalesce(d.j#>>'{source,url}',c.candidate#>>'{source,url}',i.j#>>'{rosterBeta,profileSource}',e.source_url) as provenance,
 coalesce(d.j#>>'{source,checkedAt}',c.candidate#>>'{source,checkedAt}',i.j#>>'{rosterBeta,verifiedAt}') as sourced_at
 from all_keys k left join defs d using(sport,id) left join identities i using(sport,id)
 left join commercial_billing.roster_candidates c on c.sport=k.sport and c.player_id::text=k.id
 left join commercial_billing.current_player_roster r on r.sport=k.sport and r.player_id::text=k.id
 left join nfl_roster.current_evidence e on k.sport='nfl' and e.player_id::text=k.id and e.identity_verified
)
select * from catalogue order by sport,team,pos,name,id;
