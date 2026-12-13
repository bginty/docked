import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build } from "esbuild";

test("only completed verification and initial setup schedule starter packs, with safe shop recovery", async () => {
  const member = "00000000-0000-4000-8000-000000000003";
  const env = {
    DOCKED_COMMERCIAL_SERVICE: "true",
    DOCKED_ROLLING_CORE_PACKS: "true",
  };
  const jobs: (() => Promise<void>)[] = [];
  const logs: unknown[] = [];
  const statements: string[] = [];
  let unavailable = false;
  let completed = false;
  function query(sql: TemplateStringsArray, ...args: string[]) {
    if (unavailable) throw Error("private failure");
    assert.ok(args.length && args.every((id) => id === member));
    statements.push(sql.join("?"));
    return [{ scope: "all" }];
  }
  const services = {
    sameOrigin: () => true,
    rateLimit: () => true,
    publicPhoneCommand: ({ action }: { action: string }) => ({
      verified: action === "verify",
    }),
    requireOnboardingIdentity: () => ({
      user: { id: member },
      profile: { onboarding_completed_at: completed },
    }),
    saveAppOnboarding: () => ({ ok: true, redirect: "/fantasy/play" }),
    memberCommercial: () => ({
      member,
      rewardSession: (work: (tx: typeof query, id: string) => unknown) =>
        work(query, member),
    }),
  };
  const nativeRequire = createRequire(import.meta.url);
  async function endpoint(route: string) {
    const bundle = await build({
      entryPoints: ["src/app/api/" + route + "/route.ts"],
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
      packages: "external",
      plugins: [
        {
          name: "isolated-signup",
          setup(b) {
            b.onResolve(
              { filter: /^(@\/server\/|\.\/member-commercial$)/ },
              (args) =>
                args.path === "@/server/core-starter"
                  ? undefined
                  : { path: "fixture", namespace: "mock" },
            );
            b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
              contents: "module.exports = globalThis.services",
            }));
          },
        },
      ],
    });
    const module = { exports: {} as { POST(req: Request): Promise<Response> } };
    vm.runInNewContext(bundle.outputFiles[0].text, {
      module,
      exports: module.exports,
      process: { env },
      services,
      TextDecoder,
      URL,
      Request,
      Response,
      console: { warn: (s: string) => logs.push(s) },
      require: (id: string) =>
        id === "next/server"
          ? {
              NextResponse: Response,
              after: (job: () => Promise<void>) => jobs.push(job),
            }
          : id === "server-only"
            ? {}
            : nativeRequire(id),
    });
    return (body: object) =>
      module.exports.POST(
        new Request("https://fixture.invalid/api/" + route, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      );
  }
  const verify = await endpoint("auth/phone");
  const setup = await endpoint("member");
  const shop = await endpoint("rewards/core");
  await verify({ action: "send" });
  assert.equal(jobs.length, 0);
  assert.equal((await verify({ action: "verify" })).status, 200);
  assert.equal(statements.length, 0);
  unavailable = true;
  await jobs.shift()!();
  assert.deepEqual(logs, ["core_starter_deferred"]);
  unavailable = false;
  assert.equal((await setup({ action: "app_onboarding" })).status, 200);
  await jobs.shift()!();
  assert.match(
    statements[0],
    /claim_core_starter\(.*'all'\)\s+where commercial_billing.core_starter_available/,
  );
  completed = true;
  await setup({ action: "app_onboarding" });
  const retry = { kind: "starter", sport: "nrl", expectedMember: member };
  assert.equal(
    (await shop({ ...retry, expectedMember: member.slice(0, -1) + "4" }))
      .status,
    409,
  );
  assert.equal(statements.length, 1);
  assert.deepEqual(await (await shop(retry)).json(), {
    member,
    sport: "nrl",
    allSports: true,
  });
  assert.match(statements[1], /claim_core_starter\(.*'all'\)/);
  env.DOCKED_ROLLING_CORE_PACKS = "false";
  await verify({ action: "verify" });
  assert.equal(jobs.length, 0);
  assert.equal((await shop(retry)).status, 403);
});
