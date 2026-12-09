import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";

type Pick = { slot: string; card: string };
type Draft = { revision: number; selections: Pick[]; rolling: boolean };
test("only existing entries may edit after first kickoff, and only unstarted players can change slots", async () => {
  const db = await gridironTestDb();
  try {
    const owner = randomUUID(), stranger = randomUUID();
    const as = (id:string) => db.query("select set_config('test.member',$1,false)",[id]);
    await as(owner);
    await db.exec(`insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at,published,rolling_until) values
      (2026,14,now()-interval '2 days',now()+interval '1 hour',true,now()+interval '4 days'),
      (2026,15,now()-interval '1 day',now()+interval '8 days',true,now()+interval '12 days')`);
    async function card(position:string,team:string) {
      const id=randomUUID(), player=randomUUID();
      await db.query("insert into commercial_billing.definitions values($1,$2,'nfl','RARE',$3)",[id,player,JSON.stringify({name:position,team,position})]);
      await db.query("insert into commercial_billing.packs values($1,now())",[id]);
      await db.query("insert into commercial_billing.cards values($1,$2,false,1,$1,$1)",[id,owner]);
      await db.query("insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now()-interval '3 days')",[id,owner]);
      await db.query(`insert into private.gridiron_player_deadlines(season,week,player,club,game,kickoff) values
        (2026,14,$1,$2,'game',now()+interval '3 days'),(2026,15,$1,$2,'later',now()+interval '10 days')`,[player,team]);
      return {id,player};
    }
    const early=await card('WR','MIN'), earlySpare=await card('WR','MIN'), late=await card('WR','BUF'), lateSpare=await card('WR','DET');
    const pick=(slot:string,c:{id:string}): Pick=>({slot,card:c.id});
    const fixed=pick('WR1',early), current=pick('WR2',late), change=pick('WR2',lateSpare);
    const team=async (week:number,fmt:string,revision:number|null,picks:Pick[]|null)=>
      (await db.query<{draft:Draft}>("select public_gameplay.gridiron_team(2026,$1,$2,$3,$4::jsonb) draft",[week,fmt,revision,picks===null?null:JSON.stringify(picks)])).rows[0].draft;
    const save=(rev:number,picks:Pick[])=>team(14,'OPEN',rev,picks);
    await save(0,[fixed,current]);
    await team(15,'SALARY_CAP',0,[fixed]); // Separate weeks never displace the Round 14 saved lineup.
    assert.deepEqual((await team(14,'OPEN',null,null)).selections,[fixed,current]);
    await assert.rejects(team(14,'SALARY_CAP',0,[fixed]),/Copy used in other lineup/);
    await team(14,'SALARY_CAP',0,[]); // Pre-kickoff empty draft is not an entry.
    await db.exec(`update public_gameplay.gridiron_weeks set locks_at=now()-interval '2 hours' where week=14;
      update private.gridiron_player_deadlines set kickoff=now()-interval '1 hour' where week=14 and club='MIN';
      update public_gameplay.gridiron_entries set saved_at=now()-interval '3 hours' where week=14`);
    await assert.rejects(team(14,'SALARY_CAP',1,[pick('WR1',lateSpare)]),/Round entry closed/);
    await as(stranger);
    await assert.rejects(team(14,'OPEN',0,[]),/Round entry closed/);
    await as(owner);
    await assert.rejects(save(1,[current]),/Player locked/);
    await assert.rejects(save(1,[pick('WR2',early),pick('WR1',late)]),/Player locked/);
    await assert.rejects(save(1,[fixed,pick('WR2',earlySpare)]),/Player locked/);
    await assert.rejects(save(1,[fixed,pick('WR2',early)]),/Invalid cards/);
    await db.query("update commercial_billing.cards set owner_id=$2 where id=$1",[early.id,stranger]);
    await db.query("insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now())",[early.id,stranger]);
    assert.deepEqual((await save(1,[fixed,change])).selections,[fixed,change]);
    assert.deepEqual((await save(2,[fixed,change,pick('FLEX1',late)])).selections,[fixed,change,pick('FLEX1',late)]);
    await assert.rejects(save(2,[fixed,change]),/Team changed/);
    assert.deepEqual((await team(15,'SALARY_CAP',null,null)).selections,[]); // Sold before its Round 15 kickoff.
    const slots=await db.query<{slot:string}>("select slot->>'slot' slot from public_gameplay.gridiron_slots where week=14 and member=$1",[owner]);
    assert.ok(slots.rows.some(s=>s.slot==='WR1'));
    await db.exec("update public_gameplay.gridiron_weeks set rolling_edits_paused=true where week=14");
    await assert.rejects(save(3,[fixed,change]), /Round edits paused/);
    const paused = await db.query<{can_edit:boolean}>("select (public_gameplay.gridiron_board(2026,14,'OPEN')->>'canEdit')::boolean can_edit");
    assert.equal(paused.rows[0].can_edit, false);
    await db.exec("update public_gameplay.gridiron_weeks set rolling_edits_paused=false where week=14");
    await db.query("update public_gameplay.gridiron_weeks set finalised=true where week=14");
    await assert.rejects(save(3,[fixed,change]),/Round locked/);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select * from private.gridiron_player_deadlines"),/permission denied/);
    await assert.rejects(team(14,'OPEN',null,null),/permission denied/);
  } finally { await db.close(); }
});
