import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { customerVerification } from "../src/core/customer-verification";
import { nativeDeepLink } from "../src/core/native-navigation";
import { signupJourney } from "../tests/fixtures/friend-signup-integration";
import { deliverFriendInvitation } from "../supabase/functions/docked-auth-email/friend-invitation.mjs";
import type { Sql } from "postgres";
import type { CommercialLedger } from "../src/server/commercial-ledger";

type Member = {
  id: ReturnType<typeof randomUUID>;
  session: ReturnType<typeof randomUUID>;
};
export async function friendJourneyChecks(
  f: {
    admin: Sql;
    runtime: Sql;
    ledger: CommercialLedger;
    versions: { terms: string; privacy: string };
  },
  create: (role?: string) => Promise<Member>,
  asMember: <T>(owner: Member, fn: (tx: Sql) => Promise<T>) => Promise<T>,
  sponsor: Member,
  code: string,
) {
  const { admin, runtime, ledger, versions } = f;
  const dashboard = (m: Member) =>
    admin.begin(async (tx) => {
      await tx`set local role docked_app`;
      await tx`select set_config('request.jwt.claim.sub',${m.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: m.id, session_id: m.session })},true),set_config('docked.reward_terms',${versions.terms},true),set_config('docked.reward_privacy',${versions.privacy},true)`;
      return (await tx`select private.friend_dashboard() d`)[0].d;
    });
  assert.equal((await dashboard(sponsor)).code, code);
  const reviewer = await create("owner");
  assert.equal((await dashboard(reviewer)).reason, "staff");
  const history = (actor: Member, subject: string) =>
    admin.begin(async (tx) => {
      await tx`set local role docked_app`;
      await tx`select set_config('request.jwt.claim.sub',${actor.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: actor.id, session_id: actor.session })},true)`;
      return tx`select kind from private.crm_history(${subject}::uuid,'Referrals','',1)`;
    });
  await assert.rejects(history(sponsor, sponsor.id), /privilege|permission/i);
  const env = {
    SUPABASE_URL: "https://pojoymtniryarxxunyvz.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-only",
    DOCKED_GRAPH_REFERRAL_NOTICES: "true",
    DOCKED_GRAPH_MAIL_ENABLED: "true",
    DOCKED_GRAPH_WORKER_READY: "true",
    DOCKED_GRAPH_RECIPIENT_MODE: "public-customers",
    DOCKED_GRAPH_PUBLIC_AUTH_READY: "true",
    DOCKED_GRAPH_PUBLIC_AUTH_UNTIL: "until-revoked",
  };
  let html = "";
  const rpc: typeof fetch = async (_url, init) => {
    assert.equal(typeof init?.body, "string");
    const { p_action, p_claim } = JSON.parse(String(init?.body));
    return Response.json(
      (
        await admin`select public.docked_friend_invitation_mail(${p_action},${p_claim}) result`
      )[0].result,
    );
  };
  const recipient = "referred@referral-fixture.test";
  const request = (email: string, consent = true) =>
    asMember(
      sponsor,
      async (tx) =>
        (
          await tx`select commercial_billing.request_friend_mail(${email},'nfl',${consent}) id`
        )[0].id,
    );
  await assert.rejects(request(recipient, false));
  const ticket = await request(recipient);
  const captured = async (
    messages: {
      body: { content: string };
      toRecipients: { emailAddress: { address: string } }[];
    }[],
  ) => {
    assert.equal(messages[0].toRecipients[0].emailAddress.address, recipient);
    html = messages[0].body.content;
  };
  assert.equal(await deliverFriendInvitation(env, rpc, captured), "accepted");
  assert.equal(await deliverFriendInvitation(env, rpc, captured), "idle");
  assert(html.includes(code) && html.includes("Join DOCKED"));
  const token = html.match(/signup\?invite=([a-f0-9]{64})"/)?.[1];
  const stop = html.match(/unsubscribe\?token=([a-f0-9]{64})"/)?.[1];
  assert(token && stop);
  assert.equal((await dashboard(sponsor)).sent, 1);
  assert.equal((await dashboard(sponsor)).pending, 1);
  assert.equal(
    nativeDeepLink("docked://app/signup?invite=" + token),
    "/app/signup?invite=" + token,
  );
  const linkQuery = new URLSearchParams({
    ref: code,
    campaign: "friend-standard-nine",
    sport: "nfl",
  }).toString();
  assert.equal(
    nativeDeepLink("docked://app/signup?" + linkQuery),
    "/app/signup?" + linkQuery,
  );
  assert.equal(
    nativeDeepLink("docked://app/signup?invite=" + token + "&extra=1"),
    null,
  );
  assert.equal(
    (
      await admin`select private.friend_invite_matches(${token},${code},'different@example.test') ok`
    )[0].ok,
    false,
  );
  assert.equal(
    (
      await admin`select private.friend_invite_matches(${token},'OTHER-2026',${recipient}) ok`
    )[0].ok,
    false,
  );
  assert.deepEqual(
    (await admin`select * from private.friend_invitation_context(${token})`)[0],
    { code, sport: "nfl" },
  );
  const origin = "https://docked.com.au",
    verifyUrl = origin + "/auth/verify";
  const signup = await signupJourney(admin, versions);
  try {
    for (const [index, method] of ["email", "link", "code"].entries()) {
      const email =
        method === "email" ? recipient : method + "@referral-fixture.test";
      const member: Pick<Member, "id"> = {
        id: await signup.submit(
          method,
          code,
          email,
          method === "email" ? token : undefined,
        ),
      };
      const phone = "6149876540" + index;
      const bind = async (): Promise<boolean> =>
        (
          await admin`select private.register_friend_invite(${member.id},${code},'nfl',${method === "email" ? token : null},${method}) ok`
        )[0].ok;
      assert.equal(await bind(), false);
      const [claim] = await admin<
        { id: string; entry_method: string }[]
      >`select id,entry_method from private.friend_pack_claims where joined=${member.id}`;
      assert.equal(claim.entry_method, method);
      if (method === "email")
        assert.equal(
          (
            await admin`select attributed_at from private.friend_mail_invites where id=${ticket}`
          )[0].attributed_at,
          null,
        );
      assert.equal((await dashboard(sponsor)).pending, 1);
      assert.equal(
        (
          await runtime`select * from commercial_billing.friend_pack_pending() where id=${claim.id}`
        ).length,
        0,
      );
      const ua = ["DockedIOS", "Android; wv)", "Android Chrome"][index];
      const params = new URLSearchParams({
        token_hash: "fixture_email_verification_hash",
        type: "signup",
      });
      const deps = {
        origin,
        enabled: true,
        verify: async () => {
          await admin`update auth.users set email_confirmed_at=now() where id=${member.id}`;
          return "confirmed" as const;
        },
      };
      assert.equal(
        (
          await customerVerification(
            new Request(verifyUrl + "?" + params),
            deps,
          )
        ).status,
        200,
      );
      const redirect = await customerVerification(
        new Request(verifyUrl, {
          method: "POST",
          headers: {
            "user-agent": ua,
            origin,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: params,
        }),
        deps,
      );
      assert.equal(redirect.status, 303);
      assert.equal(
        new URL(redirect.headers.get("location")!).pathname,
        index === 2 ? "/app/email-confirmed" : "/app/verified",
      );
      assert.equal(
        (
          await runtime`select * from commercial_billing.friend_pack_pending() where id=${claim.id}`
        ).length,
        0,
      );
      await admin`update auth.users set phone=${phone},phone_confirmed_at=now() where id=${member.id}`;
      await admin`insert into private.verified_phone_claims(user_id,canonical_phone) values(${member.id},${phone})`;
      const deliver = () => ledger.deliverFriendPair(claim.id, versions);
      if (method === "email") {
        await admin`update auth.users set email='changed@referral-fixture.test' where id=${member.id}`;
        await assert.rejects(deliver(), /recipient verification/);
        await admin`update auth.users set email=${recipient} where id=${member.id}`;
      }
      assert.equal(
        (await Promise.all([deliver(), deliver(), deliver()])).filter(Boolean)
          .length,
        1,
      );
      const packs =
        await admin`select member_id,product,price,opened_at,(select count(*)::int from commercial_billing.cards c where c.pack=p.id and c.owner_id=p.member_id) owned from commercial_billing.packs p where friend_claim=${claim.id}`;
      assert.deepEqual(
        packs.map((x) => x.member_id).sort(),
        [member.id, sponsor.id].sort(),
      );
      assert(
        packs.every(
          (p) =>
            p.owned === 9 &&
            p.product.type === "STANDARD" &&
            p.product.sport === "nfl" &&
            Number(p.price) === 0 &&
            p.opened_at === null,
        ),
      );
      assert.equal((await dashboard(sponsor)).earned, index + 1);
      assert.equal((await dashboard(sponsor)).recent.length, index + 1);
      assert.equal((await dashboard(sponsor)).pending, 0);
      for (const subject of [member.id, sponsor.id]) {
        const rows = await history(reviewer, subject);
        for (const kind of [
          "Referral signup",
          "Referral registration",
          "Referral pack allocated",
        ])
          assert(
            rows.some((row) => row.kind === kind),
            kind,
          );
      }
    }
  } finally {
    await signup.close();
  }
  const final = (
    await admin`select state,registered_at,email_verified_at,attributed_at,rewarded_at from private.friend_mail_invites where id=${ticket}`
  )[0];
  assert(
    final.state === "sent" &&
      final.registered_at &&
      final.email_verified_at &&
      final.attributed_at &&
      final.rewarded_at,
  );
  assert.equal(
    (await admin`select * from private.friend_invitation_context(${token})`)
      .length,
    0,
  );
  await admin`select private.stop_friend_mail(${stop})`;
  await admin`update private.friend_mail_invites set requested_at=now()-interval '8 days' where id=${ticket}`;
  const blocked = await request(recipient);
  assert.equal(
    (
      await admin`select state from private.friend_mail_invites where id=${blocked}`
    )[0].state,
    "suppressed",
  );
  for (let i = 0; i < 4; i++) await request(recipient);
  await assert.rejects(request(recipient), /Daily invitation limit/);
  assert.equal(
    (
      await admin`select has_function_privilege('authenticated','public.docked_friend_invitation_mail(text,uuid)','execute') allowed`
    )[0].allowed,
    false,
  );
  console.log(
    "PASS code, shared link, and email journeys: verified-email match, verification redirects, mobile gate, CRM, counters, suppression and limits; six complete Standard packs, no duplicate pairs.",
  );
}
