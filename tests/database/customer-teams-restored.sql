-- Run only against a network-isolated restored database, in the same transaction
-- as the migration. The operator supplies BEGIN, ON_ERROR_STOP and ROLLBACK.
do $$begin
  if current_setting('cron.launch_active_jobs', true) is distinct from 'off'
    or current_setting('pg_net.database_name', true) is distinct from 'network_worker_disabled'
    or current_setting('listen_addresses') <> '' then raise exception 'Disconnected restore required'; end if;
end$$;
do $$begin
  if has_table_privilege('docked_app','public_gameplay.personal_teams','SELECT')
     or has_function_privilege('anon','public_gameplay.personal_team(text,text,integer,jsonb)','EXECUTE')
     or has_function_privilege('authenticated','public_gameplay.personal_team(text,text,integer,jsonb)','EXECUTE')
     or has_function_privilege('docked_commercial_app','public_gameplay.personal_team(text,text,integer,jsonb)','EXECUTE')
  then raise exception 'Unexpected draft grants'; end if;
end$$;
create temp table test_members as select g,gen_random_uuid() id,gen_random_uuid() session_id from generate_series(1,2) g;
insert into auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at,role,aud)
 select id,'team-'||id||'@example.invalid',now(),'6149157000'||g,now(),'authenticated','authenticated' from test_members;
insert into public.profiles(id,country,state,age_attested,accepted_version)
 select u.id,'AU','NSW',true,p.terms_version from test_members u cross join public_gameplay.policy p where p.id;
insert into private.consent_events(user_id,purpose,granted,version,actor)
 select u.id,'privacy',true,p.privacy_version,'isolated fixture' from test_members u cross join public_gameplay.policy p where p.id;
insert into auth.sessions(id,user_id,created_at,updated_at) select session_id,id,now(),now() from test_members;
insert into private.social_profiles(user_id,handle,display_name)
 select id,'teamqa'||left(replace(id::text,'-',''),10),'Synthetic member' from test_members;
insert into commercial_billing.accounts(member_id) select id from test_members;
create temp table test_cards(g int,sport text,card uuid,slot text,spare uuid);
do $$declare s text; def commercial_billing.definitions; u record; pk uuid; c uuid; target_slot text; pos text;
begin
 foreach s in array array['nfl','afl','nrl'] loop
   pos:=case s when 'nfl' then 'QB' when 'afl' then 'DEF' else 'CTR' end;
   target_slot:=case s when 'nfl' then 'QB1' when 'afl' then 'BACK1' else 'CTR1' end;
   for u in select * from test_members order by g loop
     select * into strict def from commercial_billing.definitions d where d.sport=s and d.snapshot->>'position'=pos
       and d.rarity='RARE' and d.approved and d.issued<d.lifetime_cap and commercial_billing.roster_can_issue(s,d.player_id) order by d.id limit 1;
     pk:=gen_random_uuid();c:=gen_random_uuid();
     insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version)
       values(pk,u.id,gen_random_uuid(),jsonb_build_object('sport',s,'cards',1),100,'[]','[{"rarity":"RARE"}]','synthetic restore exercise');
     insert into commercial_billing.cards(id,definition,serial,owner_id,pack,slot) values(c,def.id,(select greatest(def.issued,coalesce(max(serial),0))+1 from commercial_billing.cards where definition=def.id),u.id,pk,0);
     update commercial_billing.packs set opened_at=now() where id=pk;
     pk:=gen_random_uuid();
     insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version)
       values(pk,u.id,gen_random_uuid(),jsonb_build_object('sport',s,'cards',1),100,'[]','[{"rarity":"RARE"}]','synthetic second copy');
     insert into commercial_billing.cards(id,definition,serial,owner_id,pack,slot)
       select gen_random_uuid(),def.id,coalesce(max(serial),0)+1,u.id,pk,0 from commercial_billing.cards where definition=def.id;
     update commercial_billing.packs set opened_at=now() where id=pk;
     insert into test_cards select u.g,s,c,target_slot,id from commercial_billing.cards where pack=pk;
   end loop;
 end loop;
end$$;
grant select on test_cards,test_members to docked_app;
update private.lounge_release set members_enabled = true where singleton;
set local role docked_app;
do $$declare u record; c record; state jsonb; p jsonb; m text; other_card uuid;
begin
 perform set_config('docked.public_gameplay','enabled',true);
 for u in select * from test_members order by g loop
   perform set_config('request.jwt.claim.sub',u.id::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',u.id,'session_id',u.session_id,'aal','aal1')::text,true);
   if private.enter_member_lounge(true) is null then raise exception 'Eligible synthetic member denied'; end if;
   insert into private.lounge_preferences(profile_id,guidelines) values(private.lounge_actor(true),'locker-room-v1');
   for c in select * from test_cards where g=u.g loop
     foreach m in array array['SALARY_CAP','OPEN'] loop
       state:=public_gameplay.personal_team(c.sport,m,null,null);
       if jsonb_array_length(state->'cards')<>2 or state->>'revision'<>'0' then raise exception 'Expected clean session-scoped draft'; end if;
       p:=jsonb_build_array(jsonb_build_object('slot',c.slot,'card',c.card));
       if m='OPEN' then
         if not exists(select 1 from jsonb_array_elements(state->'cards') x where x->>'id'=c.card::text and x->>'usedInMode'='SALARY_CAP') then raise exception 'Missing other-team reservation'; end if;
         begin perform public_gameplay.personal_team(c.sport,m,0,p); raise exception 'Shared copy accepted';
         exception when raise_exception then if sqlerrm<>'Copy used in other lineup' then raise; end if; end;
         p:=jsonb_build_array(jsonb_build_object('slot',c.slot,'card',c.spare));
       end if;
       state:=public_gameplay.personal_team(c.sport,m,0,p);
       if state->'selections'<>p or state->>'revision'<>'1' or public_gameplay.personal_team(c.sport,m,null,null)->'selections'<>p then raise exception 'Persistence failed'; end if;
       begin perform public_gameplay.personal_team(c.sport,m,0,'[]'); raise exception 'Stale writer accepted';
       exception when serialization_failure then null; end;
       select card into strict other_card from test_cards where sport=c.sport and g<>u.g;
       begin perform public_gameplay.personal_team(c.sport,m,1,jsonb_build_array(jsonb_build_object('slot',c.slot,'card',other_card))); raise exception 'Foreign card accepted';
       exception when raise_exception then if sqlerrm<>'Invalid cards, positions or salary' then raise; end if; end;
       begin perform public_gameplay.personal_team(c.sport,m,1,p||p); raise exception 'Duplicate accepted';
       exception when raise_exception then if sqlerrm<>'Invalid cards, positions or salary' then raise; end if; end;
     end loop;
     perform public_gameplay.personal_team(c.sport,'SALARY_CAP',1,'[]');
     perform public_gameplay.personal_team(c.sport,'OPEN',1,jsonb_build_array(jsonb_build_object('slot',c.slot,'card',c.card)));
   end loop;
   if jsonb_array_length(commercial_billing.social_inventory(u.id))<>6 then raise exception 'Own opened social cards missing'; end if;
 end loop;
end$$;
do $$declare writer record; reader record; post_id uuid; profile_id uuid; snap jsonb; s text;
begin
 select * into strict writer from test_members where g=1;
 select * into strict reader from test_members where g=2;
 foreach s in array array['nfl','afl','nrl'] loop
   perform set_config('request.jwt.claim.sub',writer.id::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',writer.id,'session_id',writer.session_id,'aal','aal1')::text,true);
   profile_id:=private.community_actor(writer.id,'community_social',true);
   if not exists(select 1 from private.sports where id=s) then raise exception 'Missing social sport'; end if;
   select c into strict snap from jsonb_array_elements(commercial_billing.social_inventory(writer.id)) c where c->>'sport'=s order by c->>'id' limit 1;
   insert into private.lounge_messages(author_id,channel,body,request_id,card)
     values(profile_id,s,'My synthetic card',gen_random_uuid(),snap) returning id into post_id;
   perform set_config('request.jwt.claim.sub',reader.id::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',reader.id,'session_id',reader.session_id,'aal','aal1')::text,true);
   profile_id:=private.community_actor(reader.id,'community_social',true);
   if not exists(select 1 from private.lounge_messages where id=post_id and channel=s and card=snap) then
     raise exception 'Shared card unavailable to second eligible member';
   end if;
   insert into private.lounge_messages(channel,author_id,body,request_id,reply_to)
     values(s,profile_id,'Synthetic reply',gen_random_uuid(),post_id);
 end loop;
 perform set_config('request.jwt.claims','{}',true);
 begin perform public_gameplay.personal_team('nfl','OPEN',null,null); raise exception 'Expired session accepted';
 exception when raise_exception then if sqlerrm not like '%session required%' then raise; end if; end;
end$$;
reset role;
update commercial_billing.cards set locked=true where id in(select card from test_cards where g=1 union all select spare from test_cards where g=1);
set local role docked_app;
do $$declare u record; result jsonb;begin
 select * into strict u from test_members where g=1;
 perform set_config('request.jwt.claim.sub',u.id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u.id,'session_id',u.session_id,'aal','aal1')::text,true);
 result:=public_gameplay.personal_team('afl','OPEN',null,null);
 if result->'cards'<>'[]'::jsonb or result->'selections'<>'[]'::jsonb then raise exception 'Unavailable cards persisted in team'; end if;
end$$;
reset role;
