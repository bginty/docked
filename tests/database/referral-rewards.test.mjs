import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("referral signup attribution, eligibility, isolated rights and one-time Core redemption", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const scalar = async (query, args = []) =>
    Object.values((await db.query(query, args)).rows[0])[0];
  await db.exec(`
    create schema private; create schema auth; create schema commercial_billing; create schema launch_transition;
    create role anon; create role authenticated; create role service_role;
    create role docked_app; create role docked_beta_app; create role docked_commercial_app;
    create table auth.users(id uuid primary key, created_at timestamptz default clock_timestamp(), deleted_at timestamptz);
    create table public.profiles(id uuid primary key, disabled_at timestamptz);
    create table private.verified_phone_claims(user_id uuid primary key, canonical_phone text unique);
    create table private.owner_customer_restrictions(user_id uuid primary key, restricted_at timestamptz);
    create table commercial_billing.recovery_cases(member_id uuid, state text);
    create table commercial_billing.packs(id uuid primary key default gen_random_uuid(),member_id uuid,product jsonb);
    create table private.issue_attempts_should_fail(active boolean);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function launch_transition.identity_allowed(u uuid) returns boolean language sql as $$ select exists(select from auth.users where id=u and deleted_at is null) $$;
    create function private.public_phone_verified(u uuid) returns boolean language sql as $$ select launch_transition.identity_allowed(u) and exists(select from private.verified_phone_claims where user_id=u) $$;
    create function commercial_billing.market_party_allowed(a uuid,b uuid,v text,w text) returns boolean language sql as $$
      select a=auth.uid() and v='terms' and w='privacy' and private.public_phone_verified(b) and exists(select from public.profiles where id=b and disabled_at is null)
    $$;
    -- Interface fixture for the shared allocator. The Core migration tests validate the actual issuance implementation.
    create function commercial_billing.issue_core_reward(m uuid,s text,c int,o text,k text) returns uuid language plpgsql as $$
    declare pack uuid; begin
      if exists(select from private.issue_attempts_should_fail where active) then raise exception 'supply disabled'; end if;
      if o<>'referral' or m<>auth.uid() or c not in(1,3,9) then raise exception 'allocator arguments'; end if;
      insert into commercial_billing.packs(member_id,product) values(m,jsonb_build_object('cards',c,'sport',s)) returning id into pack;
      return pack;
    end $$;
  `);
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/20261124093000_verified_referral_spins.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const account = async (phone) => {
    const id = await scalar(
      "insert into auth.users(id) values(gen_random_uuid()) returning id",
    );
    await db.query("insert into public.profiles values($1,null)", [id]);
    if (phone)
      await db.query(
        "insert into private.verified_phone_claims values($1,$2)",
        [id, phone],
      );
    return id;
  };
  const login = (id) =>
    scalar("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const panel = () =>
    scalar("select commercial_billing.referral_panel('terms','privacy')");
  const bind = (who, code) =>
    scalar("select private.bind_signup_referral($1,$2)", [who, code]);
  const spin = (id) =>
    scalar(
      "select commercial_billing.redeem_referral_spin($1,'afl','terms','privacy')",
      [id],
    );
  const inviter = await account("61400000001");
  const preExisting = await account();
  await login(inviter);
  await t.test(
    "off by default, malformed distributions rejected, client role cannot grant or redeem",
    async () => {
      assert.deepEqual(await panel(), { enabled: false });
      for (const weights of [
        "array[]::int[]",
        "array[1,2]",
        "array[0,10000,null]",
        "array[-1,10000,1]",
        "array[0,1,1]",
      ]) {
        await assert.rejects(
          db.exec(
            "update private.referral_policy set enabled=true,weights=" +
              weights,
          ),
        );
      }
      assert.equal(
        await scalar(
          "select has_table_privilege('authenticated','private.referral_spins','INSERT')",
        ),
        false,
      );
      assert.equal(
        await scalar(
          "select has_function_privilege('authenticated','commercial_billing.redeem_referral_spin(uuid,text,text,text)','EXECUTE')",
        ),
        false,
      );
      assert.equal(
        await scalar(
          "select has_function_privilege('docked_app','private.qualify_referrals(uuid,boolean,text,text)','EXECUTE')",
        ),
        false,
      );
    },
  );
  await db.exec(
    "update private.referral_policy set enabled=true,weights=array[5000,3000,2000]",
  );
  const code = (await panel()).code;
  const joined = await account();
  await t.test(
    "one new signup may bind exactly once, before verified phone no reward exists",
    async () => {
      assert.equal(
        await scalar("select private.referral_code_available($1)", [code]),
        true,
      );
      assert.equal(await bind(inviter, code), false);
      assert.equal(await bind(preExisting, code), false);
      assert.equal(await bind(joined, "INVALID"), false);
      assert.equal(await bind(joined, code), true);
      assert.equal(await bind(joined, code), false);
      assert.equal((await panel()).available, 0);
    },
  );
  await db.query(
    "insert into private.verified_phone_claims values($1,'61400000002')",
    [joined],
  );
  await t.test(
    "recovery hold blocks award, confirmed verification and sponsor retries produce one spin",
    async () => {
      await db.query(
        "insert into commercial_billing.recovery_cases values($1,'OPEN')",
        [joined],
      );
      assert.equal((await panel()).available, 0);
      await db.exec("delete from commercial_billing.recovery_cases");
      await login(joined);
      await db.exec(
        "select commercial_billing.confirm_referral('terms','privacy')",
      );
      assert.equal((await panel()).available, 0);
      await login(inviter);
      assert.equal((await panel()).available, 1);
      assert.equal((await panel()).available, 1);
    },
  );
  const pending = (await panel()).next;
  const historicalWeights = pending.weights;
  const historicalDraw = await scalar(
    "select draw from private.referral_spins where id=$1",
    [pending.id],
  );
  const historicalInvitee = await account();
  assert.equal(await bind(historicalInvitee, code), true);
  await db.exec("update private.referral_policy set enabled=false");
  // Reservation stand-in. Native PostgreSQL acceptance runs the production
  // reservation, Standard allocator, guarded completion and concurrency path.
  await db.exec(`create function commercial_billing.issue_referral_standard(m uuid,s text,c int,t uuid)
    returns uuid language sql as $$ insert into commercial_billing.packs(member_id,product)
      values(m,jsonb_build_object('cards',c,'sport',s,'type','STANDARD')) returning id $$;`);
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/20261124121000_referral_nine_outcomes.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  assert.deepEqual(await panel(), { enabled: false });
  assert.equal(await scalar("select private.referral_program_open()"), false);
  await db.exec("update private.referral_policy set enabled=true");
  assert.equal(await scalar("select private.referral_program_open()"), true);
  assert.equal(
    await scalar(
      "select has_function_privilege('anon','private.referral_program_open()','EXECUTE')",
    ),
    false,
  );
  assert.deepEqual((await panel()).weights, [5, 3, 1]);
  assert.deepEqual((await panel()).next.weights, historicalWeights);
  assert.equal(
    await scalar("select draw from private.referral_spins where id=$1", [
      pending.id,
    ]),
    historicalDraw,
  );
  await assert.rejects(
    db.exec("update private.referral_policy set weights=array[5556,3333,1111]"),
  );
  await t.test(
    "no stolen spin, failed allocation rolls back, policy edits preserve earned odds, retry returns original pack",
    async () => {
      await login(joined);
      await assert.rejects(spin(pending.id));
      await login(inviter);
      const savedDraw = await scalar(
        "select draw from private.referral_spins where id=$1",
        [pending.id],
      );
      const expectedCards = savedDraw < 5000 ? 1 : savedDraw < 8000 ? 3 : 9;
      await db.exec(
        "insert into private.issue_attempts_should_fail values(true)",
      );
      await assert.rejects(spin(pending.id));
      assert.equal((await panel()).available, 1);
      await db.exec("delete from private.issue_attempts_should_fail");
      assert.deepEqual((await panel()).next.weights, [5000, 3000, 2000]);
      const prize = await spin(pending.id);
      assert.equal(prize.count, expectedCards);
      assert.equal(prize.type, "CORE");
      assert.deepEqual(await spin(pending.id), prize);
      assert.equal((await panel()).available, 0);
      assert.equal(
        await scalar("select count(*)::int from commercial_billing.packs"),
        1,
      );
    },
  );
  await t.test(
    "a legacy invite qualifying after upgrade retains its Core schedule",
    async () => {
      await db.query(
        "insert into private.verified_phone_claims values($1,'61400000019')",
        [historicalInvitee],
      );
      const next = (await panel()).next;
      assert.deepEqual(next.weights, historicalWeights);
      assert.equal((await spin(next.id)).type, "CORE");
    },
  );
  await t.test(
    "all nine equiprobable slots map to five singles, three triples and one nine-card Standard pack",
    async () => {
      const counts = [];
      for (let slot = 0; slot < 9; slot++) {
        const id = await account("6140100000" + slot);
        assert.equal(await bind(id, code), true);
        const ticket = (await panel()).next;
        assert.deepEqual(ticket.weights, [5, 3, 1]);
        const assigned = await scalar(
          "select draw from private.referral_spins where id=$1",
          [ticket.id],
        );
        assert.ok(Number.isInteger(assigned) && assigned >= 0 && assigned < 9);
        // Exhaustively exercise every boundary using a privileged fixture edit.
        await db.query(
          "update private.referral_spins set draw=$1 where id=$2",
          [slot, ticket.id],
        );
        const [earned] = await db.transaction(async (tx) => {
          const [row] = (
            await tx.query(
              "select commercial_billing.redeem_referral_spin($1,'afl','terms','privacy') prize",
              [ticket.id],
            )
          ).rows;
          assert.equal(row.prize.standardPending, true);
          await tx.query(
            "update private.referral_spins set pack=$1,redeemed_at=clock_timestamp() where id=$2",
            [row.prize.id, ticket.id],
          );
          return [row.prize];
        });
        assert.equal(earned.type, "STANDARD");
        assert.equal(earned.slot, slot);
        const recovered = await spin(ticket.id);
        assert.equal(recovered.id, earned.id);
        assert.equal(recovered.count, earned.count);
        assert.equal(recovered.slot, slot);
        counts.push(earned.count);
      }
      assert.deepEqual(counts, [1, 3, 1, 3, 1, 9, 1, 3, 1]);
    },
  );
  await t.test(
    "re-registration with the same verified phone cannot fund another spin",
    async () => {
      await db.query(
        "delete from private.verified_phone_claims where user_id=$1",
        [joined],
      );
      const replacement = await account("61400000002");
      assert.equal(await bind(replacement, code), true);
      assert.equal((await panel()).available, 0);
      assert.equal(
        await scalar(
          "select count(*)::int from private.referral_spins where joined=$1",
          [replacement],
        ),
        0,
      );
    },
  );
});
