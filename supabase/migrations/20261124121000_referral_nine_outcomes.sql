-- New signups use nine equiprobable Standard-pack slots. Earlier signups and
-- already-earned spins retain their original 10,000-bucket Core schedule.
lock table private.referral_policy in access exclusive mode;
do $$ begin
 if exists (select from private.referral_policy where enabled) then
   raise exception 'Close the existing referral policy before changing its schedule';
 end if;
end $$;
alter table private.referral_policy drop constraint referral_policy_weights_check;
update private.referral_policy set weights=array[5,3,1] where singleton;
alter table private.referral_policy alter column weights set not null;
alter table private.referral_policy add constraint referral_standard_schedule
 check (weights=array[5,3,1]);

create function private.referral_program_open() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.referral_policy where singleton and enabled and weights=array[5,3,1])
$$;
revoke all on function private.referral_program_open() from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
grant execute on function private.referral_program_open() to docked_app;

-- Only the new schedule is drawn from nine slots. A legacy signup can qualify
-- after migration and must still receive a draw on its saved historical scale.
create function private.assign_referral_draw() returns trigger
language plpgsql set search_path='' as $$
declare weights integer[]; bytes bytea; sample integer;
begin
 select s.weights into strict weights from private.referral_signups s where s.joined=new.joined;
 if weights=array[5,3,1] then
   loop
     bytes:=uuid_send(gen_random_uuid());
     sample:=get_byte(bytes,0)*256+get_byte(bytes,1);
     if sample<65529 then
       new.draw:=sample%9;
       exit;
     end if;
   end loop;
 else
   new.draw:=private.referral_draw();
 end if;
 return new;
end $$;
revoke all on function private.assign_referral_draw() from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
alter table private.referral_spins alter column draw drop default;
create trigger assign_frozen_draw before insert on private.referral_spins
 for each row execute function private.assign_referral_draw();

create or replace function commercial_billing.redeem_referral_spin(p_spin uuid,p_sport text,p_terms text,p_privacy text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 m uuid:=auth.uid(); existing uuid; weights integer[]; draw integer;
 cards integer; earned uuid; family text; slot integer;
begin
 if not exists(select from private.referral_policy where enabled for share)
 or not commercial_billing.market_party_allowed(m,m,p_terms,p_privacy)
 or p_sport is null or p_sport not in ('afl','nfl','nrl')
 then raise exception 'Referral unavailable'; end if;
 select t.pack,s.weights,t.draw into existing,weights,draw from private.referral_spins t join private.referral_signups s using(joined)
 where t.id=p_spin and s.sponsor=m for update of t;
 if not found then raise exception 'Spin unavailable'; end if;
 if weights=array[5,3,1] then
   if draw not between 0 and 8 then raise exception 'Invalid referral outcome'; end if;
   family:='STANDARD'; slot:=draw;
   cards:=(array[1,3,1,3,1,9,1,3,1])[slot+1];
 else
   family:='CORE';
   cards:=case when draw<weights[1] then 1 when draw<weights[1]+weights[2] then 3 else 9 end;
 end if;
 if existing is not null then
   return (select jsonb_build_object('id',p.id,'count',p.product->'cards','sport',p.product->'sport','type',family,'slot',slot)
           from commercial_billing.packs p where p.id=existing and p.member_id=m);
 end if;
 if family='STANDARD' then
   -- CommercialLedger completes its normal Standard allocation in this transaction.
   -- The reservation cannot commit until the pack, custody and redeemed ticket agree.
   earned:=commercial_billing.issue_referral_standard(m,p_sport,cards,p_spin);
   if earned is null then raise exception 'Pack unavailable'; end if;
   return jsonb_build_object('id',earned,'count',cards,'sport',p_sport,'type',family,'slot',slot,'standardPending',true);
 end if;
 earned:=commercial_billing.issue_core_reward(m,p_sport,cards,'referral',p_spin::text);
 if earned is null then raise exception 'Pack unavailable'; end if;
 update private.referral_spins set pack=earned,redeemed_at=clock_timestamp() where id=p_spin;
 return jsonb_build_object('id',earned,'count',cards,'sport',p_sport,'type',family,'slot',slot);
end $$;
