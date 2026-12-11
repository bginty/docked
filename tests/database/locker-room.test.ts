import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { checkLoungePulls } from "../fixtures/lounge-pull-checks";
import { multiSportDatabase } from "../fixtures/multi-sport-db";
import { messageInput, eligibleAnnouncement } from "../../src/core/locker-room";

test("Lounge media and sender are server-owned; channels and announcement defaults are bounded", () => {
  const command = { requestId: randomUUID(), channel: "main", body: "My pull" };
  assert(messageInput.safeParse(command).success);
  for (const extra of [
    { channel: "nba" },
    { card: { name: "Invented" } },
    { imageUrl: "https://invalid" },
    { userId: randomUUID() },
    { body: "https://invalid" },
  ])
    assert(!messageInput.safeParse({ ...command, ...extra }).success);
  assert(eligibleAnnouncement("ICON", "anonymous", "customer", true));
  for (const tier of ["CORE", "RARE", "ELITE", "ULTRA_RARE"])
    assert(!eligibleAnnouncement(tier, "named", "customer", true));
  assert(!eligibleAnnouncement("LEGENDARY", "off", "customer", true));
  assert(!eligibleAnnouncement("ICON", "named", "test", true));
  assert(!eligibleAnnouncement("ICON", "named", "reconciliation", true));
  assert(!eligibleAnnouncement("ICON", "named", "customer", false));
});
test("Lounge migration: verified member admission, consent, ownership of messages, duplicate keys, channel replies, blocks, muted and retired sessions", async () => {
  // Exercise the full Lounge schema without unrelated hosted billing dependencies.
  const d = await multiSportDatabase(undefined, false, undefined, true, true,
    name => name < "20261205035005" || name.includes("_lounge_"));
  try {
    await d.q(
      "insert into private.region_policies(country,state,version,effective_from,effective_to,review_at,approved,minimum_age,evidence,features) values('AU','NSW','lounge-qa','2020-01-01','2100-01-01','2100-01-01',true,18,'Isolated Lounge test',array['public_profiles','community_social'])",
    );
    const ids: string[] = [];
    for (const u of [d.user, d.other]) {
      await d.q(
        "insert into public.profiles(id,country,state,age_attested,accepted_version) values($1,'AU','NSW',true,'lounge-qa')",
        [u],
      );
      ids.push(
        (
          await d.q(
            "insert into private.social_profiles(user_id,handle,display_name,visibility) values($1,$2,'Fictional member','members') returning id",
            [u, "qa" + u.replaceAll("-", "").slice(0, 14)],
          )
        )[0].id,
      );
    }
    const login = async (u: string) => {
      await d.pg.exec("reset role");
      await d.asUser(u);
      await d.pg.exec("set role docked_app");
    };
    await login(d.user);
    assert.equal(
      (await d.q("select private.lounge_actor(false) id"))[0].id,
      null,
    );
    await assert.rejects(
      d.q("insert into private.lounge_members(profile_id) values($1)", [
        ids[0],
      ]),
      /permission denied/i,
    );
    await d.pg.exec("reset role");
    const enter = async () =>
      (await d.q("select private.enter_member_lounge(false) as id"))[0].id;
    await login(d.user);
    assert.equal(await enter(), null);
    await d.pg.exec("reset role");
    await d.q("update private.lounge_release set members_enabled=true");
    await login(d.user);
    assert.equal(await enter(), null, "unverified phone");
    for (const [index, user] of [d.user, d.other].entries()) {
      await d.pg.exec("reset role");
      await d.q("update auth.users set phone=$2,phone_confirmed_at=now() where id=$1", [
        user, "+6149157000" + index,
      ]);
      await login(user);
      assert.equal(await enter(), ids[index]);
      assert.equal(await enter(), ids[index], "repeat visit");
      await assert.rejects(d.q("update private.lounge_release set members_enabled=false"), /permission denied/i);
    }
    await d.pg.exec("reset role");
    await d.q("update private.lounge_members set banned=true where profile_id=$1", [ids[0]]);
    await login(d.user);
    assert.equal(await enter(), null, "re-entry preserves ban");
    await d.pg.exec("reset role");
    await d.q("update private.lounge_members set banned=false where profile_id=$1", [ids[0]]);
    await login(d.user);
    const rid = randomUUID();
    const send = (
      actor: string,
      id = rid,
      channel = "main",
      parent: string | null = null,
    ) =>
      d.q(
        "insert into private.lounge_messages(channel,author_id,request_id,body,reply_to) values($1,$2,$3,'Great pull',$4) returning id",
        [channel, actor, id, parent],
      );
    await assert.rejects(send(ids[0]), /row-level security/);
    const directId = randomUUID();
    const direct = (actor: string, peer: string, request: string) =>
      d.q("insert into private.lounge_direct_messages(sender,recipient,request_id,body) values($1,$2,$3,'Hello') on conflict(sender,request_id) do nothing", [actor,peer,request]);
    await assert.rejects(direct(ids[0], ids[1], directId), /row-level security/);
    await d.q(
      "insert into private.lounge_preferences(profile_id,guidelines) values($1,'locker-room-v1')",
      [ids[0]],
    );
    const mid = (await send(ids[0]))[0].id;
    assert.equal((await d.q("select private.direct_chat_peer($1) allowed",[ids[1]]))[0].allowed,true);
    // Register only the recipient for direct alerts. No real providers are contacted.
    const endpoint = 'native:apns:' + 'de'.repeat(32);
    const directDevice = async (op:string) => (await d.q("select private.lounge_direct_device($1,'{}',$2) enabled",[endpoint,op]))[0].enabled;
    await d.pg.exec("reset role");
    await d.q("insert into public.notification_preferences(user_id,quiet_start,quiet_end) values($1,0,0) on conflict(user_id) do update set quiet_start=0,quiet_end=0",[d.other]);
    await login(d.other);
    assert.equal(await directDevice('status'),false);
    assert.equal(await directDevice('enable'),true);
    await login(d.user);
    assert.equal(await directDevice('status'),false);
    await direct(ids[0],ids[1],directId);
    await direct(ids[0],ids[1],directId);
    await assert.rejects(d.q("select * from private.claim_lounge_direct_push()"),/permission denied/);
    await d.pg.exec("reset role");
    const notices = await d.q("select recipient_id,actor_id,title,href from private.social_notifications where group_key='Direct messages'");
    assert.deepEqual(notices,[{recipient_id:ids[1],actor_id:ids[0],title:'New direct message',href:'/notifications?direct='+ids[0]}]);
    assert.deepEqual(await d.q("select enabled from private.lounge_devices where endpoint=$1",[endpoint]),[{enabled:false}]);
    await d.pg.exec("set role docked_lounge_push");
    const claimDirect = () => d.q("select * from private.claim_lounge_direct_push()");
    const [alert] = await claimDirect();
    assert.equal(alert?.peer,ids[0]);
    assert.equal(alert.endpoint,endpoint);
    assert.equal(alert.body,undefined);
    assert.deepEqual(await claimDirect(),[]);
    await d.q("select private.finish_lounge_direct_push($1,$2,'sent')",[alert.id,randomUUID()]);
    await d.q("select private.finish_lounge_direct_push($1,$2,'sent')",[alert.id,alert.lease]);
    await d.pg.exec("reset role");
    assert.deepEqual(await d.q("select state from private.lounge_direct_deliveries"),[{state:'sent'}]);
    // Each subcase rolls back its synthetic message and preference changes.
    for (const reason of ["opt out","mute","block","paused","quiet","expired session"]) {
      await d.pg.exec("begin");
      await login(d.user);
      await direct(ids[0],ids[1],randomUUID());
      await d.pg.exec("reset role");
      if(reason==="opt out") {
        await login(d.other); assert.equal(await directDevice('disable'),false);
        assert.equal(await directDevice('enable'),true); // Fresh opt-in cannot replay the old delivery.
        await d.pg.exec("reset role");
      } else if(reason==="mute" || reason==="block") {
        const table=reason==="mute"?"private.social_mutes":"private.social_blocks";
        await d.q("insert into "+table+"(actor_id,target_id) values($1,$2)",[ids[1],ids[0]]);
      } else if(reason==="paused") await d.q("update public.notification_preferences set paused=true where user_id=$1",[d.other]);
      else if(reason==="quiet") await d.q("update public.notification_preferences set quiet_start=extract(hour from now() at time zone 'Australia/Melbourne')::int,quiet_end=(extract(hour from now() at time zone 'Australia/Melbourne')::int+1)%24 where user_id=$1",[d.other]);
      else await d.q("update auth.sessions set not_after=now()-interval '1 hour' where id=$1",[d.sessions[d.other]]);
      await d.pg.exec("set role docked_lounge_push");
      const claimed = await claimDirect();
      if (reason === "quiet") {
        assert.equal(claimed.length, 1, "a new DM can alert during the recipient's overnight hours");
        assert.equal(claimed[0].peer, ids[0]);
        assert.equal(claimed[0].endpoint, endpoint);
      } else assert.deepEqual(claimed, [], reason);
      await d.pg.exec("reset role; rollback");
    }
    await login(d.user);
    await assert.rejects(direct(ids[0],ids[0],randomUUID()),/row-level security/);
    await assert.rejects(direct(ids[1],ids[0],randomUUID()),/row-level security/);
    await login(d.other);
    assert.deepEqual(await d.q("select body from private.lounge_direct_messages"),[{body:"Hello"}]);
    const [testMessage] = await d.q("select id,seen_at from private.lounge_direct_messages");
    assert.equal(testMessage.seen_at,null,"inbox, thread reads and a sent push do not mark a message seen");
    const markSeen = (peer: string) => d.q("select private.mark_lounge_direct_seen($1,array[$2::uuid])",[peer,testMessage.id]);
    await login(d.user);
    await markSeen(ids[1]);
    const readTime = async () => (await d.q("select seen_at::text as stamp from private.lounge_direct_messages where id=$1",[testMessage.id]))[0].stamp;
    assert.equal(await readTime(),null,"senders cannot acknowledge their own message");
    await assert.rejects(d.q("update private.lounge_direct_messages set seen_at=now()"),/permission denied/);
    await d.pg.exec("reset role; set role anon");
    await assert.rejects(d.q("select body from private.lounge_direct_messages"),/permission denied/);
    await assert.rejects(markSeen(ids[0]),/permission denied/);
    const third = randomUUID();
    d.sessions[third] = randomUUID();
    await d.pg.exec("reset role; begin");
    await d.q("insert into auth.users(id,email_confirmed_at,phone,phone_confirmed_at) values($1,now(),'+61491570009',now())",[third]);
    await d.q("insert into auth.sessions(id,user_id) values($1,$2)",[d.sessions[third],third]);
    await d.q("insert into public.profiles(id,country,state,age_attested,accepted_version) values($1,'AU','NSW',true,'lounge-qa')",[third]);
    await d.q("insert into private.social_profiles(user_id,handle,display_name) values($1,'observer','Observer')",[third]);
    await login(third);
    assert.ok(await enter());
    assert.deepEqual(await d.q("select body from private.lounge_direct_messages"),[]);
    await markSeen(ids[0]);
    await login(d.user);
    assert.equal(await readTime(),null,"another member cannot mark this conversation");
    await d.pg.exec("rollback");
    await login(d.other);
    await assert.rejects(d.q("select private.mark_lounge_direct_seen($1,array_fill($2::uuid,array[41]))",[ids[0],testMessage.id]),/invalid message batch/i);
    await markSeen(ids[0]);
    const firstSeen = await readTime();
    assert.ok(firstSeen);
    await markSeen(ids[0]);
    assert.equal(await readTime(),firstSeen,"repeat views keep the original receipt");
    await login(d.user);
    assert.equal(await readTime(),firstSeen,"sender can see the recipient's acknowledgement");
    await d.q("insert into private.lounge_presence(profile_id,channel) values($1,'afl')", [ids[0]]);
    await assert.rejects(d.q("insert into private.lounge_presence(profile_id,channel) values($1,'nrl')", [ids[1]]), /row-level security/);
    await d.q("insert into private.lounge_reactions(message_id,profile_id,emoji) values($1,$2,'⭐')", [mid, ids[0]]);
    await d.q("delete from private.lounge_reactions where message_id=$1 and emoji='⭐'", [mid]);
    await login(d.other);
    assert.deepEqual(await d.q("select channel from private.lounge_presence"), [{channel:"afl"}]);
    await d.pg.exec("reset role");
    await d.q("update private.lounge_presence set seen_at=now()-interval '2 minutes'");
    await login(d.other);
    assert.deepEqual(await d.q("select channel from private.lounge_presence"), []);
    await login(d.user);
    await d.q("insert into private.lounge_presence(profile_id,channel) values($1,'nrl') on conflict(profile_id) do update set channel=excluded.channel,seen_at=now()", [ids[0]]);
    await d.pg.exec("reset role");
    await d.q("insert into private.social_blocks(actor_id,target_id) values($1,$2)", ids);
    await login(d.other);
    assert.deepEqual(await d.q("select body from private.lounge_direct_messages"),[]);
    assert.equal((await d.q("select private.direct_chat_peer($1) allowed",[ids[0]]))[0].allowed,false);
    await assert.rejects(markSeen(ids[0]),/chat unavailable/i);
    await login(d.user);
    await assert.rejects(direct(ids[0],ids[1],randomUUID()),/row-level security/);
    await login(d.other);
    assert.deepEqual(await d.q("select channel from private.lounge_presence"), []);
    await d.pg.exec("reset role");
    await d.q("delete from private.social_blocks where actor_id=$1 and target_id=$2", ids);
    await login(d.user);
    await assert.rejects(send(ids[0]), /duplicate key/);
    await assert.rejects(send(ids[1], randomUUID()), /row-level security/);
    await assert.rejects(send(ids[0], randomUUID(), "afl", mid), /foreign key/);
    await login(d.other);
    assert.equal(
      (await d.q("select id from private.lounge_messages")).length,
      1,
    );
    // The transport carries no message text, user details, or frozen card metadata.
    await d.pg.exec("reset role");
    assert.deepEqual(
      (await d.q("select payload,topic,private from realtime.messages"))[0],
      { payload: {}, topic: "lounge:main", private: true },
    );
    await login(d.other);
    await assert.rejects(d.q("select private.lounge_review()"), /Owner MFA/);
    await d.q(
      "insert into private.lounge_reports(reporter,message,target,reason) values($1,$2,'message','spam')",
      [ids[1], mid],
    );
    await assert.rejects(
      d.q("select * from private.lounge_reports"),
      /permission denied/,
    );
    await d.pg.exec("reset role");
    await d.q(
      "insert into private.roles(user_id,role) values($1,'owner') on conflict(user_id) do update set role='owner'",
      [d.other],
    );
    await login(d.other);
    const report = (await d.q("select private.lounge_review() r"))[0].r
      .reports[0];
    const reviewKey = randomUUID();
    const review = () =>
      d.q(
        "select private.lounge_moderate($1,$2,'warn','Please follow the community guidelines',null) id",
        [report.id, reviewKey],
      );
    assert.equal((await review())[0].id, (await review())[0].id);
    await login(d.user);
    assert.match(
      (await d.q("select private.lounge_warning() note"))[0].note,
      /guidelines/,
    );
    await d.q(
      "select private.lounge_device('https://fcm.googleapis.com/fake', '{}', 'enable')",
    );
    await d.q(
      "update private.lounge_preferences set replies=true where profile_id=$1",
      [ids[0]],
    );
    const apns = "native:apns:" + "ab".repeat(32);
    const fcm = "native:fcm:" + "x".repeat(1024);
    const register = (endpoint: string, operation: string) =>
      d.q("select private.lounge_native_reply_device($1,$2) enabled", [endpoint, operation]);
    assert.equal((await register(apns, "enable"))[0].enabled, true);
    assert.equal((await register(fcm, "enable"))[0].enabled, true);
    await assert.rejects(register(fcm + "x", "enable"), /Invalid device/);
    await login(d.other);
    await d.q(
      "insert into private.lounge_preferences(profile_id,guidelines) values($1,'locker-room-v1')",
      [ids[1]],
    );
    await send(ids[1], randomUUID(), "main", mid);
    await d.pg.exec("reset role");
    await d.pg.exec("set role docked_lounge_push");
    const jobs = await d.q("select * from private.claim_lounge_push()");
    assert.deepEqual(jobs.map(j => j.endpoint).sort(), [apns, fcm, "https://fcm.googleapis.com/fake"].sort());
    assert.equal(
      (await d.q("select * from private.claim_lounge_push()")).length,
      0,
    );
    for (const job of jobs)
      await d.q("select private.finish_lounge_push($1,$2,'expired')", [job.id, job.lease]);
    // Follow the two-member flow through posting, inbox, push worker, opt-out and moderation.
    await login(d.user);
    await register(apns,"enable");
    await login(d.other);
    const tag = "qa"+d.user.replaceAll("-","").slice(0,14);
    const tagged = async (body:string, parent:string|null=null) => (await d.q(
      "insert into private.lounge_messages(channel,author_id,request_id,body,reply_to) values('main',$1,$2,$3,$4) returning id",
      [ids[1],randomUUID(),body,parent]))[0].id;
    const msg=await tagged("Hi @"+tag.toUpperCase()+" and @"+tag+"!");
    const plain=await tagged("mail@"+tag+".example");
    const both=await tagged("Thanks @"+tag,mid);
    const broadcastKey=randomUUID();
    const broadcast=async()=> (await d.q("select private.lounge_community_notice($1,'Service update',false) r",[broadcastKey]))[0].r;
    const company=await broadcast();
    assert.equal(company.members,1);
    assert.equal(company.devices,1);
    assert.deepEqual(await broadcast(),company);
    await d.pg.exec("reset role");
    const inbox=async(id:string)=>d.q("select recipient_id,href from private.social_notifications where lounge_message_id=$1",[id]);
    assert.deepEqual(await inbox(msg),[{recipient_id:ids[0],href:"/fantasy/social?channel=main&focus="+msg}]);
    assert.deepEqual(await inbox(company.id),[{recipient_id:ids[0],href:"/fantasy/social?channel=main&focus="+company.id}]);
    assert.deepEqual(await inbox(plain),[]);
    assert.deepEqual((await d.q("select category from private.lounge_deliveries where message=$1",[both])).map(r=>r.category),["reply"]);
    await d.pg.exec("set role docked_lounge_push");
    const alerts=await d.q("select id,lease,category,message from private.claim_lounge_notifications(true)");
    assert(alerts.some(r=>r.message===msg && r.category==="mention"));
    assert(alerts.some(r=>r.message===company.id && r.category==="community"));
    for(const alert of alerts) await d.q("select private.finish_lounge_push($1,$2,'sent')",[alert.id,alert.lease]);
    await d.pg.exec("reset role");
    await d.q("update private.lounge_messages set removed_at=now() where id=$1",[msg]);
    assert.deepEqual(await inbox(msg),[]);
    await login(d.user);
    await register(apns,"disable");
    await login(d.other);
    await d.q("update private.lounge_preferences set replies=true where profile_id=$1", [ids[1]]);
    assert.equal((await register(fcm, "enable"))[0].enabled, true);
    await login(d.user);
    assert.equal((await register(fcm, "status"))[0].enabled, false);
    assert.equal(
      (
        await d.q(
          "select private.lounge_device('https://fcm.googleapis.com/fake','{}','status') enabled",
        )
      )[0].enabled,
      false,
    );
    await checkLoungePulls(d, ids[0]);
    await login(d.user);
    await d.q("update private.lounge_preferences set replies=false,company_alerts=false where profile_id=$1", [ids[0]]);
    const notice = (key: string, giveaway: boolean) => d.q(
      "select private.lounge_community_notice($1,'Pack giveaway',$2) result", [key, giveaway]);
    await assert.rejects(notice(randomUUID(), true), /Owner MFA/);
    await assert.rejects(register(apns, "enable"), /Select a Lounge alert/);
    await login(d.other);
    assert.equal((await notice(randomUUID(), true))[0].result.devices, 0);
    await login(d.user);
    const consent = (on: boolean) => d.q("update private.lounge_preferences set giveaway_opt_in_at=case when $2 then now() end where profile_id=$1", [ids[0], on]);
    await consent(true);
    assert.equal((await register(apns, "enable"))[0].enabled, true);
    await login(d.other);
    assert.equal((await notice(randomUUID(), false))[0].result.devices, 0);
    const key = randomUUID(), published = (await notice(key, true))[0].result;
    assert.equal(published.devices, 1);
    assert.deepEqual((await notice(key, true))[0].result, published);
    await assert.rejects(notice(key, false), /Request conflict/);
    const full = "Round update\n" + "Gridiron and Rugby. ".repeat(360) + "Final paragraph.";
    const articleKey = randomUUID();
    const publish = (key: string, body: string) => d.q("select private.publish_lounge_company($1,$2) result", [key,body]);
    const article = (await publish(articleKey, full))[0].result;
    assert.deepEqual((await publish(articleKey, full))[0].result, article);
    await assert.rejects(publish(articleKey, full + "different"), /Request conflict/);
    await login(d.user);
    assert.equal((await d.q("select body from private.lounge_company_bodies where message_id=$1",[article.id]))[0].body,full);
    await assert.rejects(publish(randomUUID(), full), /Owner MFA/);
    await assert.rejects(d.q("update private.lounge_company_bodies set body='changed' where message_id=$1",[article.id]),/permission denied/);
    await assert.rejects(send(ids[0],randomUUID(),"main",article.id), /reactions only/);
    await d.q("insert into private.lounge_reactions(message_id,profile_id,emoji) values($1,$2,'🔥')",[article.id,ids[0]]);
    await send(ids[0],randomUUID(),"main",published.id);
    await d.pg.exec("reset role");
    assert.equal((await inbox(article.id)).length,1);
    await d.q("update private.lounge_messages set removed_at=now() where id=$1",[article.id]);
    await login(d.user);
    assert.equal((await d.q("select body from private.lounge_company_bodies where message_id=$1",[article.id])).length,0);
    await login(d.other);
    const claimGiveaway = async () => {
      await d.pg.exec("reset role; set role docked_lounge_push");
      assert.equal((await d.q("select * from private.claim_lounge_push() where message=$1", [published.id])).length, 0);
      return d.q("select category,message,endpoint from private.claim_lounge_notifications(true) where category='giveaway'");
    };
    await login(d.user);
    await consent(false);
    assert.equal((await claimGiveaway()).length, 0);
    await login(d.user);
    await consent(true);
    assert.equal((await claimGiveaway()).length, 0, "re-enabling cannot revive an earlier giveaway");
    await login(d.other);
    const next = (await notice(randomUUID(), true))[0].result;
    assert.deepEqual((await claimGiveaway()).map(j => [j.category,j.message,j.endpoint]), [["giveaway",next.id,apns]]);
    // The owner role alone does not confer the company identity.
    await d.pg.exec("reset role");
    await d.q("insert into private.roles(user_id,role) values($1,'owner') on conflict(user_id) do update set role='owner'", [d.user]);
    await d.q("insert into private.lounge_official_member(user_id) values($1)", [d.other]);
    const canSpeak = async () => (await d.q("select private.can_speak_as_docked() ok"))[0].ok;
    const officialPost = (id: string) => d.q("insert into private.lounge_messages(channel,author_id,request_id,body,as_docked) values('afl',$1,$2,'Fixture official reply',true) returning id,announcement,important", [id, randomUUID()]);
    const officialLike = (id: string) => d.q("insert into private.lounge_reactions(message_id,profile_id,emoji,as_docked) values($1,$2,'👍',true)", [mid,id]);
    await login(d.user);
    assert.equal(await canSpeak(), false);
    await assert.rejects(officialPost(ids[0]), /row-level security/);
    await assert.rejects(officialLike(ids[0]), /row-level security/);
    await assert.rejects(d.q("update private.lounge_official_member set user_id=$1", [d.user]), /permission denied/);
    await assert.rejects(d.q("insert into private.lounge_official_chat_delegates(user_id) values($1)", [d.user]), /permission denied/);
    await d.pg.exec("reset role");
    await d.q("insert into private.lounge_official_chat_delegates(user_id) values($1)", [d.user]);
    await login(d.user);
    assert.equal(await canSpeak(), true);
    const delegated = (await officialPost(ids[0]))[0];
    const personal = (await send(ids[0], randomUUID()))[0];
    const authored = await d.q("select id, author_id, as_docked from private.lounge_messages where id in ($1,$2)", [delegated.id, personal.id]);
    assert.equal(authored.length, 2);
    for (const post of authored) {
      assert.equal(post.author_id, ids[0]);
      assert.equal(post.as_docked, post.id === delegated.id);
    }
    await d.q("insert into private.lounge_reactions(message_id,profile_id,emoji,as_docked) values($1,$2,'👍',true)", [delegated.id, ids[0]]);
    await d.q("select set_config('request.jwt.claims',jsonb_build_object('sub',$1::uuid,'session_id',$2::uuid,'aal','aal1')::text,false)", [d.user,d.sessions[d.user]]);
    assert.equal(await canSpeak(), false);
    await assert.rejects(officialPost(ids[0]), /row-level security/);
    await login(d.user);
    await d.pg.exec("reset role");
    await assert.rejects(d.q("insert into beta_fantasy.team_names(user_id,name) values($1,'DOCKED Fantasy')", [d.user]), /Docked team name reserved/);
    await d.q("delete from private.roles where user_id=$1", [d.user]);
    await login(d.user);
    assert.equal(await canSpeak(), false);
    await login(d.other);
    assert.equal(await canSpeak(), true);
    await d.q("select set_config('request.jwt.claims',jsonb_build_object('sub',$1::uuid,'session_id',$2::uuid,'aal','aal1')::text,false)", [d.other,d.sessions[d.other]]);
    assert.equal(await canSpeak(), false);
    await login(d.other);
    await d.q("insert into private.lounge_preferences(profile_id,guidelines) values($1,'locker-room-v1') on conflict(profile_id) do nothing", [ids[1]]);
    const official = (await officialPost(ids[1]))[0];
    assert.equal(official.announcement, false);
    assert.equal(official.important, false);
    await d.q("delete from private.lounge_reactions where message_id=$1 and profile_id=$2 and emoji='👍'", [mid,ids[1]]);
    await officialLike(ids[1]);
    await assert.rejects(officialLike(ids[1]), /duplicate key/);
    const likes = await d.q("select case when r.as_docked then 'Docked' else p.display_name end as name from private.lounge_reactions r join private.social_profiles p on p.id=r.profile_id where r.message_id=$1 and r.profile_id=$2 and r.emoji='👍'", [mid,ids[1]]);
    assert.deepEqual(likes, [{name:"Docked"}]);
    await d.pg.exec("reset role");
    await d.q("insert into beta_fantasy.team_names(user_id,name) values($1,'Docked')", [d.other]);
    await d.q("delete from private.roles where user_id=$1", [d.other]);
    await login(d.other);
    assert.equal(await canSpeak(), false);
    await assert.rejects(officialPost(ids[1]), /row-level security/);
    await d.pg.exec("reset role");
    await d.q(
      "insert into private.social_blocks(actor_id,target_id) values($1,$2)",
      ids,
    );
    await login(d.other);
    assert.equal(
      (await d.q("select id from private.lounge_messages where id=$1", [mid]))
        .length,
      0,
    );
    await d.pg.exec("reset role");
    await d.q(
      "update private.lounge_members set muted_until=now()+interval '1 hour' where profile_id=$1",
      [ids[0]],
    );
    await login(d.user);
    await assert.rejects(send(ids[0], randomUUID()), /row-level security/);
    await d.pg.exec("reset role");
    await d.q(
      "update auth.sessions set not_after=now()-interval '2 minutes' where id=$1",
      [d.sessions[d.user]],
    );
    await login(d.user);
    assert.equal(
      (await d.q("select id from private.lounge_messages")).length,
      0,
    );
    for (const role of [
      "anon",
      "authenticated",
      "service_role",
      "docked_commercial_app",
    ])
      assert.equal(
        (
          await d.q(
            "select has_table_privilege($1,'private.lounge_messages','select') ok",
            [role],
          )
        )[0].ok,
        false,
      );
  } finally {
    await d.pg.close();
  }
});
