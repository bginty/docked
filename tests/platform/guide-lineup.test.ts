import { test } from "node:test";
import assert from "node:assert/strict";
import { lineupGaps } from "../../src/core/lineup-gaps";
import { nflSeven } from "../../src/core/nfl-seven";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";
import { guideLinks, sportGuides } from "../../src/core/sport-guides";
import { expiredSessionReturnPath, memberReturnPath } from "../../src/core/member-access-recovery";
for (const sport of ["afl", "nrl", "nfl"] as const) {
  const config = sport === "nfl" ? nflSeven : approvedAustralianLineup(sport);
  const cards = config.slots.map((s,i) => ({ id: String(i), player_id: String(i), tier:"CORE", sport, listed:false, status:"active", position:s.positions[0] }));
  test(sport + " guide and first team use current rules and safe destinations", () => {
    const guide = sportGuides[sport], links = guideLinks(sport);
    assert.equal(guide.count, config.slots.length);
    assert.equal(guide.shape.reduce((sum,part) => sum + parseInt(part),0), guide.count);
    assert.equal(Math.round(parseFloat(guide.cap) * 1e6),config.salaryCap);
    assert.equal(links.signup, "/app/signup?sport="+sport);
    assert.equal(memberReturnPath(new URL(links.login,"https://example.invalid").searchParams.get("next")),"/fantasy/play?sport="+sport);
    assert.equal(expiredSessionReturnPath("/fantasy/play",new URLSearchParams("sport="+sport+"&token=secret")),"/fantasy/play?sport="+sport);
    assert.equal(lineupGaps(cards, [], "CORE_ONLY", config).total,0);
    assert.equal(lineupGaps(cards, [{card:"0",slot:config.slots[0].id}], "OPEN", config).fit,cards.length-1);
    for(const patch of [{tier:"RARE"},{listed:true},{usedInMode:true},{kickoffLocked:true},{status:"inactive"},{sport:"other"},{player_id:"1"}])
      assert.equal(lineupGaps([{...cards[0], ...patch},...cards.slice(1)], [], "CORE_ONLY", config).total,1);
    assert.equal(lineupGaps([], [], "SALARY_CAP", config).total, guide.count);
  });
}
test("alternate positions and interchangeable copies never consume a player twice", () => {
  const team = approvedAustralianLineup("afl");
  const dual = {id:"a",player_id:"P", position:"DEF", eligible_positions:["DEF","MID"],tier:"CORE", status:"active", listed:false};
  const six = Array.from({length:6},(_,n)=>({...dual, id:String(n),player_id:String(n),eligible_positions:["DEF"]}));
  const report = lineupGaps([dual,...six,{...dual,id:"b"}], [],"OPEN",team);
  assert.equal(report.fit,7);
  assert.match(report.summary,/7 MID/);
  assert.equal(expiredSessionReturnPath("/fantasy/play",new URLSearchParams("sport=evil")),"/fantasy/play");
});
