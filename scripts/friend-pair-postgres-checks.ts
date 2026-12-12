import assert from "node:assert/strict";
import type { UUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import type { CommercialLedger } from "../src/server/commercial-ledger";
import { eligibleMarketPack } from "../src/server/market-funding";
import { friendJourneyChecks } from "./friend-journey-checks";

type Member = { id: UUID; session: UUID };
export async function friendPairChecks(f: { admin: Sql; runtime: Sql; ledger: CommercialLedger; versions: {terms:string;privacy:string} },
  createMember: (role?: string) => Promise<Member>,
  asMember: <T>(m: Member, cb: (tx: Sql) => Promise<T>) => Promise<T>) {
  const { admin, runtime, ledger, versions } = f;
  // Extend the short-lived ledger fixture to include the real notification constraints.
  const schema = readFileSync("supabase/migrations/20261003002709_phase3_social_core.sql","utf8");
  const start = schema.indexOf("create table private.social_notifications (");
  assert(start >= 0);
  await admin.unsafe(`alter table private.social_profiles add unique(id), add column handle text;
    create table private.social_posts(id uuid primary key);`);
  await admin.unsafe(schema.slice(start, schema.indexOf("\n);",start)+3));
  const released = readFileSync("supabase/migrations/20261202041006_round_one_referral_card_issuance.sql","utf8");
  await admin.unsafe(released.slice(released.indexOf("create function commercial_billing.current_round_one_pack")));
  await admin.unsafe(readFileSync("supabase/migrations/20261212050356_friend_pack_referrals.sql","utf8"));
  await admin.unsafe("alter table private.consent_events add column if not exists actor text");
  // The customer checkout does not install the separate staff project. Exercise its guarded history extension here.
  await admin.unsafe(`create function private.crm_staff_actor() returns uuid language plpgsql set search_path='' as $$
    begin
      if not exists(select from private.roles where user_id=auth.uid() and role='owner') then raise insufficient_privilege; end if;
      return auth.uid();
    end $$;
    create function private.crm_history(member uuid,section text,needle text,page_number integer)
    returns table(at timestamptz,kind text,detail text,reference text) language plpgsql stable security definer set search_path='' as $$
    begin
      perform private.crm_staff_actor();
      return query with events(t,k,d,r) as (
        select null::timestamptz,''::text,''::text,''::text where false
        union all select f.recorded_at,'Referral signup','Earlier promotion',member::text
        from (values (now())) f(recorded_at) where section='Referrals')
      select * from events order by t desc limit 26 offset ((page_number-1)*25);
    end $$;
    revoke all on function private.crm_staff_actor(),private.crm_history(uuid,text,text,integer) from public;
    grant execute on function private.crm_history(uuid,text,text,integer) to docked_app;`);
  await admin.unsafe(readFileSync("supabase/migrations/20261212055427_friend_invitation_journey.sql","utf8"));
  await admin.unsafe(readFileSync("supabase/migrations/20261212073053_owner_friend_sponsorship.sql","utf8"));
  assert.equal((await admin`select private.friend_packs_open() open`)[0].open,false);
  await admin`update private.friend_pack_program set enabled_since=now()-interval '1 second'`;
  await admin`update commercial_billing.control set approvals=approvals || '{"referralPackValidUntil":"infinity"}'::jsonb`;
  const codeFor = (m:Member) => asMember(m, async tx => (await tx`select commercial_billing.my_friend_invite() code`)[0].code);
  const sponsor = await createMember();
  await admin`update private.social_profiles set handle='river_bird' where user_id=${sponsor.id}`;
  const code = await codeFor(sponsor);
  assert.match(code,/^RIVER_BIRD-\d{4}$/);
  await friendJourneyChecks(f,createMember,asMember,sponsor,code);
  await admin`update private.social_profiles set handle='new_name' where user_id=${sponsor.id}`;
  assert.equal(await codeFor(sponsor),code);
  assert.match((await admin`select title from private.social_notifications where dedupe_key=${"friend-welcome:"+sponsor.id}`)[0].title,new RegExp(code));
  assert.equal((await runtime`select has_function_privilege('authenticated','commercial_billing.reserve_friend_pair(uuid,text,text)','execute') direct`)[0].direct,false);
  const newcomer=await createMember();
  await admin`update private.social_profiles set handle='river_bird' where user_id=${newcomer.id}`;
  assert.equal(await codeFor(newcomer),code+"-1");
  const bind=async (m:Member,sport="nfl") => (await admin`select private.bind_friend_pack(${m.id},${code.toLowerCase()},${sport}) ok`)[0].ok;
  assert.equal(await bind(sponsor),false);
  assert.equal(await bind(newcomer),true);
  assert.equal(await bind(newcomer,"afl"),false);
  const [{id}] = await admin`select id from private.friend_pack_claims where joined=${newcomer.id}`;
  const dispatch=()=>ledger.deliverFriendPair(id,versions);
  await admin`update auth.users set email_confirmed_at=null where id=${newcomer.id}`;
  assert.equal((await runtime`select * from commercial_billing.friend_pack_pending() where id=${id}`).length,0);
  assert.equal(await dispatch(),false);
  await admin`update auth.users set email_confirmed_at=now() where id=${newcomer.id}`;
  await admin`update private.friend_pack_claims set retry_after=now() where id=${id}`;
  // Throw only on the second pack, after the first one and its cards have been written.
  await admin.unsafe(`create function private.fixture_stop_pair() returns trigger language plpgsql as $$
    begin if new.friend_claim is not null and exists(select from commercial_billing.packs p where p.friend_claim=new.friend_claim)
    then raise exception 'Fixture second pack failure'; end if; return new; end $$;
    create trigger fixture_stop_pair before insert on commercial_billing.packs for each row execute function private.fixture_stop_pair();`);
  await assert.rejects(dispatch(),/Fixture second pack failure/);
  assert.equal((await admin`select count(*)::int n from commercial_billing.packs where friend_claim=${id}`)[0].n,0);
  assert.equal((await admin`select issuance_txid from private.friend_pack_claims where id=${id}`)[0].issuance_txid,null);
  await admin.unsafe("drop trigger fixture_stop_pair on commercial_billing.packs");
  const finance=async()=>(await admin`select (select count(*) from commercial_billing.journals) journals,(select count(*) from commercial_billing.lots) lots`)[0];
  const before=await finance();
  assert.equal((await Promise.all([dispatch(),dispatch(),dispatch(),dispatch()])).filter(Boolean).length,1);
  assert.equal(await dispatch(),false);
  const packs=await admin`select * from commercial_billing.packs where friend_claim=${id}`;
  assert.deepEqual(packs.map(p=>p.member_id).sort(),[sponsor.id,newcomer.id].sort());
  for(const p of packs) {
    assert.equal(p.product.type,"STANDARD"); assert.equal(p.product.cards,9); assert.equal(p.product.sport,"nfl");
    assert.equal(p.opened_at,null); assert.equal(Number(p.price),0);
    assert.equal((await ledger.openPack(p.member_id,p.id,async()=>{})).cards.length,9);
    assert.equal((await admin`select ${eligibleMarketPack(admin,"acceptance")} eligible from commercial_billing.packs p where p.id=${p.id}`)[0].eligible,true);
  }
  assert.deepEqual(await finance(),before);
  assert.equal((await admin`select count(*)::int n from private.social_notifications where dedupe_key like ${"friend-pack:"+id+":%"}`)[0].n,2);
  // A newly registered account cannot earn another pair using a previously rewarded mobile.
  const repeat = await createMember();
  assert.equal(await bind(repeat),true);
  const [{canonical_phone:mobile}] = await admin`select canonical_phone from private.verified_phone_claims where user_id=${newcomer.id}`;
  await admin`delete from private.verified_phone_claims where user_id in (${newcomer.id},${repeat.id})`;
  await admin`update auth.users set phone=${mobile} where id=${repeat.id}`;
  await admin`insert into private.verified_phone_claims(user_id,canonical_phone) values(${repeat.id},${mobile})`;
  const [second] = await admin`select id from private.friend_pack_claims where joined=${repeat.id}`;
  assert.equal(await ledger.deliverFriendPair(second.id,versions),false);
  assert.equal((await admin`select count(*)::int n from commercial_billing.packs where friend_claim=${second.id}`)[0].n,0);
  const owner = await createMember("owner");
  assert.equal(await codeFor(owner), null);
  await admin`insert into private.friend_owner_sponsors(member) values(${owner.id})`;
  await admin`update private.social_profiles set handle='owner_fixture' where user_id=${owner.id}`;
  const ownerCode = await codeFor(owner);
  assert.match(ownerCode, /^OWNER_FIXTURE-\d{4}$/);
  const ownerDashboard = () => admin.begin(async tx => {
    await tx`set local role docked_app`;
    await tx`select set_config('request.jwt.claim.sub',${owner.id},true),set_config('request.jwt.claims',${JSON.stringify({sub:owner.id,session_id:owner.session})},true),set_config('docked.reward_terms',${versions.terms},true),set_config('docked.reward_privacy',${versions.privacy},true)`;
    return (await tx`select private.friend_dashboard() dashboard`)[0].dashboard;
  });
  assert.equal((await ownerDashboard()).customerOnly, true);
  assert.equal((await ownerDashboard()).code, ownerCode);
  assert.equal((await admin`select private.bind_friend_pack(${owner.id},${code},'afl') ok`)[0].ok,false);
  const customer = await createMember();
  const email = (await admin`select email from auth.users where id=${customer.id}`)[0].email;
  const ticket = await asMember(owner, async tx => (await tx`select commercial_billing.request_friend_mail(${email},'nfl',true) id`)[0].id);
  // Other test invitations may already be queued. Isolate this dispatch in the fixture.
  await admin`update private.friend_mail_invites set requested_at=now()-interval '1 hour' where id=${ticket}`;
  const job = (await admin`select public.docked_friend_invitation_mail('claim',gen_random_uuid()) job`)[0].job;
  assert.equal(job.customerOnly,true);
  assert.equal(job.code,ownerCode);
  assert.equal((await admin`select private.register_friend_invite(${customer.id},${ownerCode},'nfl',${job.token},'email') ok`)[0].ok,true);
  const claim = (await admin`select id from private.friend_pack_claims where joined=${customer.id}`)[0].id;
  await assert.rejects(admin`update private.friend_pack_claims set customer_only=false where id=${claim}`,/immutable/);
  await admin`update auth.users set email_confirmed_at=null where id=${customer.id}`;
  assert.equal(await ledger.deliverFriendPair(claim,versions),false);
  await admin`update auth.users set email_confirmed_at=now() where id=${customer.id}`;
  await admin`update private.friend_pack_claims set retry_after=now() where id=${claim}`;
  const beforeOwnerReferral=await finance();
  const counts=await Promise.all([1,2,3].map(()=>ledger.deliverFriendPair(claim,versions)));
  assert.deepEqual(counts.filter(Boolean),[1]);
  const awarded=await admin`select member_id,product,opened_at from commercial_billing.packs where friend_claim=${claim}`;
  assert.equal(awarded.length,1);
  assert.equal(awarded[0].member_id,customer.id);
  assert.equal(awarded[0].product.sport,'nfl');
  assert.equal(awarded[0].product.type,'STANDARD');
  assert.equal(awarded[0].opened_at,null);
  assert.equal((await admin`select count(*)::int n from commercial_billing.cards c join commercial_billing.packs p on p.id=c.pack where p.friend_claim=${claim} and c.owner_id=${customer.id}`)[0].n,9);
  assert.equal((await admin`select count(*)::int n from private.social_notifications where dedupe_key like ${"friend-pack:"+claim+":%"}`)[0].n,1);
  assert.equal((await ownerDashboard()).earned,0);
  assert.deepEqual(await finance(),beforeOwnerReferral);
  console.log("PASS approved owner invitation: one unopened Standard 9-card pack for the verified customer, zero owner rewards, concurrent retries and immutable entitlement.");
  await admin`delete from public.profiles where id=${sponsor.id}`;
  assert.equal((await admin`select count(*)::int n from private.friend_invites where member=${sponsor.id}`)[0].n,0);
  assert.equal((await admin`select count(*)::int n from commercial_billing.packs where friend_claim=${id}`)[0].n,2);
  await admin`update private.friend_pack_program set enabled_since=null`;
  assert.equal((await admin`select private.friend_code_available(${code},'NSW') ok`)[0].ok,false);
  console.log("PASS fixed referral: welcome code and collision, self/duplicate signup rejection, verification, complete rollback, four concurrent claims, two unopened packs with nine owned cards each, inbox notices, zero financial postings, opening and marketplace provenance.");
}
