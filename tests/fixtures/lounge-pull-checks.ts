import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { multiSportDatabase } from "./multi-sport-db";

export async function checkLoungePulls(
  d: Awaited<ReturnType<typeof multiSportDatabase>>,
  author: string,
) {
  await d.pg.exec("reset role");
  await d.q("insert into commercial_billing.accounts(member_id) values($1)", [
    d.user,
  ]);
  const def = randomUUID(),
    player = randomUUID(),
    payment = "b".repeat(64),
    copy = randomUUID(),
    pack = randomUUID();
  await d.q(
    "update commercial_billing.control set issuance_enabled=true,policy_version='commercial-closed-loop-2026-11-01-v1',approvals=$1",
    [
      {
        ...Object.fromEntries(
          [
            "owner",
            "legal",
            "googlePlay",
            "privacy",
            "retention",
            "refundRecovery",
            "playerRights",
            "supplyReconciliation",
          ].map((k) => [k, "ISOLATED FIXTURE ONLY"]),
        ),
        validUntil: "2099-01-01T00:00:00Z",
        withdrawals: false,
        prizes: false,
        paidEntry: false,
        nba: false,
      },
    ],
  );
  await d.q(
    "insert into commercial_billing.definitions(id,player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot) values($1,$2,'afl','ICON',1,true,'Synthetic isolated fixture','{}')",
    [def, player],
  );
  await d.q(
    "insert into commercial_billing.receipts(key,member_id,account_binding,environment,product,state,encrypted_reference,money_recorded,credited) values($1,$2,$1,'commercial','{}','PURCHASED','synthetic',true,true)",
    [payment, d.user],
  );
  await d.pg.exec("begin");
  await d.q(
    'insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version)values($1,$2,$3,\'{"sport":"afl","cards":1}\',100,$4,\'[{"rarity":"ICON"}]\',\'isolated synthetic fixture\')',
    [
      pack,
      d.user,
      randomUUID(),
      JSON.stringify([{ receipt: payment, amount: 100, lot: randomUUID() }]),
    ],
  );
  await d.q(
    "insert into commercial_billing.cards(id,definition,serial,owner_id,pack,slot) values($1,$2,1,$3,$4,0)",
    [copy, def, d.user, pack],
  );
  await d.pg.exec("commit");
  await d.asUser(d.user);
  const art = {
    id: copy,
    sport: "afl",
    tier: "ICON",
    player_id: player,
    name: "Fictional Player",
  };
  const record = () =>
    d.q("select private.record_lounge_reveal($1,$2,$3)", [
      pack,
      copy,
      JSON.stringify(art),
    ]);
  await record();
  assert.equal((await d.q("select * from private.lounge_pulls")).length, 0);
  await d.q(
    "update commercial_billing.packs set opened_at=clock_timestamp() where id=$1",
    [pack],
  );
  await d.q(
    "update private.lounge_preferences set announcement='off' where profile_id=$1",
    [author],
  );
  await record();
  assert.equal((await d.q("select * from private.lounge_pulls")).length, 0);
  await d.q(
    "update private.lounge_preferences set announcement='anonymous' where profile_id=$1",
    [author],
  );
  await d.pg.exec("begin");
  await record();
  await d.pg.exec("rollback");
  assert.equal((await d.q("select * from private.lounge_pulls")).length, 0);
  await d.asUser(d.other);
  await record();
  assert.equal((await d.q("select * from private.lounge_pulls")).length, 0);
  await d.asUser(d.user);
  await record();
  await record();
  await d.q("select private.deliver_lounge_pulls()");
  await d.q("select private.deliver_lounge_pulls()");
  assert.deepEqual(
    Array.from(await d.q(
      "select identify_sharer,card->>'id' copy from private.lounge_messages where announcement",
    )),
    [{ identify_sharer: false, copy }],
  );
  assert.equal(
    (
      await d.q("select count(*)::int n from commercial_billing.cards where id=$1", [
        copy,
      ])
    )[0].n,
    1,
  );
}
