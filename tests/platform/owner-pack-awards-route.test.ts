import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";
import { commercialPack } from "../../src/core/commercial-billing";
import { OwnerPackAwardRejected } from "../../src/core/owner-pack-awards";

const nativeRequire = createRequire(import.meta.url);
const owner = "11111111-1111-4111-8111-111111111111";
const member = "22222222-2222-4222-8222-222222222222";
const session = "33333333-3333-4333-8333-333333333333";
const command = {
  request: "44444444-4444-4444-8444-444444444444",
  member,
  reason: "PROMOTION",
  reference: "Isolated promotion fixture",
  confirmed: true,
  lines: [
    {
      sport: "nfl",
      family: "PREMIUM",
      size: 1,
      quantity: 1,
      configurationHash: commercialPack("nfl", "PREMIUM", 1).configurationHash,
    },
    {
      sport: "nfl",
      family: "STANDARD",
      size: 9,
      quantity: 1,
      configurationHash: commercialPack("nfl", "STANDARD", 9).configurationHash,
    },
  ],
};

async function load(
  entry: string,
  stubs: Record<string, unknown>,
  env: Record<string, string> = {},
) {
  stubs = { "server-only": {}, ...(stubs["@/server/auth"] ? { "./auth": stubs["@/server/auth"] } : {}), ...stubs };
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "award-boundaries",
        setup(b) {
          b.onResolve({ filter: /.*/ }, (args) =>
            Object.hasOwn(stubs, args.path)
              ? { path: args.path, external: true }
              : undefined,
          );
        },
      },
    ],
  });
  const module = {
    exports: {} as Record<string, (...args: any[]) => Promise<any>>,
  };
  vm.runInNewContext(result.outputFiles[0].text, {
    module,
    exports: module.exports,
    Error,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    Buffer,
    TextDecoder,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    console,
    process: { env },
    require: (name: string) =>
      Object.hasOwn(stubs, name) ? stubs[name] : nativeRequire(name),
  });
  return module.exports;
}

test("a prompt on a second device cannot override a saved choice or count an extra open", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  try {
    await pg.exec(`create schema private;
      create table private.consent_events(id uuid default gen_random_uuid(), user_id uuid, purpose text,
        granted boolean, version text, actor text, created_at timestamptz);
      create table private.native_app_opens(open_id uuid primary key);`);
    const mod = await load("src/server/native-app-opens.ts", {
      "@/core/auth-readiness": { currentConsentVersions: () => ({ privacy: "test" }) },
      "./db": { db: () => ({
        begin: (work: (tx: unknown) => Promise<unknown>) => pg.transaction(async connection => {
          const tag = (parts: TemplateStringsArray, value: string) =>
            connection.query(parts.join("$1"), [value]);
          const unsafe = async (sql: string, args: unknown[]) => (await connection.query(sql, args)).rows;
          return work(Object.assign(tag, { unsafe }));
        }),
      }) },
    });
    await mod.setOpenPreference(member, false, {});
    await mod.setOpenPreference(member, true, { openId: session });
    await mod.setOpenPreference(owner, true, { openId: owner });
    await mod.setOpenPreference(owner, false);
    await mod.setOpenPreference(owner, true, { openId: session });
    assert.deepEqual((await pg.query("select user_id, granted from private.consent_events order by created_at")).rows, [
      { user_id: member, granted: false }, { user_id: owner, granted: true }, { user_id: owner, granted: false },
    ]);
    assert.deepEqual((await pg.query("select open_id from private.native_app_opens")).rows, [{ open_id: owner }]);
  } finally {
    await pg.close();
  }
});

class AccessError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 429,
  ) {
    super(message);
  }
}
function request(
  body: string,
  origin = "https://fixture.invalid",
  actor: string | null = owner,
) {
  const headers: Record<string, string> = {
    origin,
    "content-type": "application/json",
  };
  if (actor !== null) headers["x-docked-owner"] = actor;
  return new Request("https://fixture.invalid/api/admin/pack-awards", {
    method: "POST",
    headers,
    body,
  });
}

test("award HTTP boundary rejects other origins, absent owner binding and malformed/oversize bodies before mutation", async () => {
  let calls = 0;
  const route = await load("src/app/api/admin/pack-awards/route.ts", {
    "@/server/auth": {
      sameOrigin: (r: Request) =>
        r.headers.get("origin") === "https://fixture.invalid",
    },
    "@/server/owner-pack-awards": {
      OwnerPackAwardAccessError: AccessError,
      ownerPackAward: async () => {
        calls++;
        return {};
      },
    },
  });
  for (const r of [
    request("{}", "https://attacker.invalid"),
    request("{}", undefined, null),
    request("{}", undefined, "not-a-user"),
  ])
    assert.equal((await route.POST(r)).status, 403);
  for (const body of ["{", "x".repeat(8193)])
    assert.equal((await route.POST(request(body))).status, 400);
  assert.equal(calls, 0);
});

test("successful award passes the exact command and expected owner and cannot be publicly cached", async () => {
  const route = await load("src/app/api/admin/pack-awards/route.ts", {
    "@/server/auth": { sameOrigin: () => true },
    "@/server/owner-pack-awards": {
      OwnerPackAwardAccessError: AccessError,
      ownerPackAward: async (input: unknown, expected: string) => {
        assert.equal(JSON.stringify(input), JSON.stringify(command));
        assert.equal(expected, owner);
        return { id: "saved-award", request: command.request, actor: owner };
      },
    },
  });
  const r = await route.POST(request(JSON.stringify(command)));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await r.json()).id, "saved-award");
});

test("unknown database or connection failures preserve pending recovery and hide private error detail", async () => {
  let error: Error = Error("private connection credential or table error");
  const route = await load("src/app/api/admin/pack-awards/route.ts", {
    "@/server/auth": { sameOrigin: () => true },
    "@/server/owner-pack-awards": {
      OwnerPackAwardAccessError: AccessError,
      ownerPackAward: async () => {
        throw error;
      },
    },
  });
  const uncertain = await route.POST(request(JSON.stringify(command)));
  assert.equal(uncertain.status, 503);
  const body = await uncertain.json();
  assert.equal(body.outcome, undefined);
  assert(!JSON.stringify(body).includes("credential"));
  for (const message of [
    "Privileged MFA required",
    "Active Owner MFA required",
    "Current Owner session required",
  ]) {
    error = Error(message);
    const denied = await route.POST(request(JSON.stringify(command)));
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).outcome, undefined);
  }
  error = new AccessError("Wait briefly, then retry the saved award.", 429);
  const limited = await route.POST(request(JSON.stringify(command)));
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).outcome, undefined);
});

test("only a definitive ledger decline allows editing a saved award", async () => {
  const route = await load("src/app/api/admin/pack-awards/route.ts", {
    "@/server/auth": { sameOrigin: () => true },
    "@/core/owner-pack-awards": { OwnerPackAwardRejected },
    "@/server/owner-pack-awards": {
      OwnerPackAwardAccessError: AccessError,
      ownerPackAward: async () => {
        throw new OwnerPackAwardRejected(
          "The full selection is unavailable. No packs were issued.",
        );
      },
    },
  });
  const result = await route.POST(request(JSON.stringify(command)));
  assert.equal(result.status, 409);
  assert.equal((await result.json()).outcome, "rejected");
});

test("award history validates bounded pagination and the expected owner", async () => {
  let calls = 0;
  const route = await load("src/app/api/admin/pack-awards/route.ts", {
    "@/server/auth": {},
    "@/server/owner-pack-awards": {
      OwnerPackAwardAccessError: AccessError,
      ownerPackAwardsView: async (offset: number, expected: string) => {
        calls++;
        assert.equal(offset, 50);
        assert.equal(expected, owner);
        return { awards: [], next: null };
      },
    },
  });
  const get = (query: string, bound = true) =>
    new Request(`https://fixture.invalid/api/admin/pack-awards${query}`, {
      headers: bound ? { "x-docked-owner": owner } : {},
    });
  for (const query of [
    "?offset=-1",
    "?offset=100001",
    "?offset=1.5",
    "?member=forged",
  ])
    assert.equal((await route.GET(get(query))).status, 400);
  assert.equal((await route.GET(get("?offset=50", false))).status, 403);
  assert.equal(calls, 0);
  const valid = await route.GET(get("?offset=50"));
  assert.equal(valid.status, 200);
  assert.equal(calls, 1);
  assert.equal(valid.headers.get("cache-control"), "private, no-store");
});

test("actual owner adapter binds verified MFA/session claims to the commercial transaction and rejects stale owner tabs", async () => {
  let roleAllowed = true,
    limited = false,
    preview = false,
    runtimeCalls = 0,
    writes = 0;
  const claims: unknown[][] = [];
  const tx: any = async (
    _parts: TemplateStringsArray,
    ...values: unknown[]
  ) => {
    claims.push(values);
    return [];
  };
  const env = {
    DOCKED_COMMERCIAL_SERVICE: "true",
    DOCKED_BETA_STAGING: "false",
  };
  const adapter = await load(
    "src/server/owner-pack-awards.ts",
    {
      "server-only": {},
      "./auth": {
        requireRole: async (roles: string[]) => {
          assert.equal(JSON.stringify(roles), '["owner"]');
          if (!roleAllowed) throw Error("Role denied");
          return { user: { id: owner }, sessionId: session, aal: "aal2" };
        },
      },
      "./db": { rateLimit: async () => !limited },
      "@/core/auth-readiness": {
        currentConsentVersions: () => ({
          terms: "approved-terms",
          privacy: "approved-privacy",
        }),
      },
      "@/core/isolated-public-preview.mjs": {
        assertIsolatedPublicPreview: () => preview,
      },
      "./commercial-runtime": {
        commercialRuntime: async () => {
          runtimeCalls++;
          return {
            ledger: {
              awardPacks: async (
                actor: string,
                value: any,
                authorize: (tx: any) => Promise<void>,
                versions: any,
              ) => {
                assert.equal(actor, owner);
                assert.equal(value.member, member);
                assert.equal(versions.terms, "approved-terms");
                await authorize(tx);
                writes++;
                return { request: value.request };
              },
              ownerPackAwards: async (
                _actor: string,
                authorize: (tx: any) => Promise<void>,
              ) => {
                await authorize(tx);
                return { awards: [] };
              },
            },
          };
        },
      },
    },
    env,
  );
  await assert.rejects(
    () => adapter.ownerPackAward(command, member),
    /Owner changed/,
  );
  assert.equal(runtimeCalls, 0);
  await adapter.ownerPackAward(command, owner);
  assert.equal(writes, 1);
  assert.equal(claims[0][0], owner);
  assert.deepEqual(JSON.parse(claims[0][1] as string), {
    sub: owner,
    session_id: session,
    aal: "aal2",
  });
  roleAllowed = false;
  await assert.rejects(
    () => adapter.ownerPackAward(command, owner),
    /Role denied/,
  );
  roleAllowed = true;
  limited = true;
  await assert.rejects(
    () => adapter.ownerPackAward(command, owner),
    /Too many/,
  );
  limited = false;
  preview = true;
  await assert.rejects(
    () => adapter.ownerPackAward(command, owner),
    /read-only/,
  );
  assert.equal(writes, 1);
  await adapter.ownerPackAwardsView(0, owner);
  assert.equal(claims.length, 2);
});

test("owner award adapter cannot activate beta or a disabled commercial service", async () => {
  for (const env of [
    { DOCKED_BETA_STAGING: "true", DOCKED_COMMERCIAL_SERVICE: "true" },
    { DOCKED_BETA_STAGING: "false", DOCKED_COMMERCIAL_SERVICE: "false" },
  ]) {
    const adapter = await load(
      "src/server/owner-pack-awards.ts",
      {
        "server-only": {},
        "./auth": {
          requireRole: async () => ({
            user: { id: owner },
            sessionId: session,
            aal: "aal2",
          }),
        },
        "./db": {
          rateLimit: async () => {
            throw Error("Unexpected admission");
          },
        },
        "./commercial-runtime": {
          commercialRuntime: async () => {
            throw Error("Unexpected ledger");
          },
        },
      },
      env,
    );
    await assert.rejects(
      () => adapter.ownerPackAward(command, owner),
      /unavailable in this environment/,
    );
  }
});

test("commercial handoff requires an enabled first-party receiver, verified owner and matching staff identity", async () => {
  const h = new Headers({origin:"https://staff.docked.com.au", authorization:"Bearer synthetic", "x-docked-owner":owner});
  let verified = 0;
  const helper = await load("src/server/commercial-tool-owner.ts", {
    "server-only": {}, "next/headers": {headers: async () => h},
    "./auth": { sameOrigin: () => false, verifiedStaffToolOwner: async (token: string) => {
      assert.equal(token, "synthetic"); verified++; return {user:{id:owner},aal:"aal2"};
    }, requireRole: async () => { throw Error("No customer-site session"); } },
  }, {DOCKED_HOSTED_PRODUCTION:"true",SITE_URL:"https://docked.com.au",DOCKED_STAFF_TOOLS_OWNER_IDS:owner});
  assert.equal((await helper.commercialToolOwner()).user.id, owner);
  assert.equal(verified,1);
  h.set("x-docked-owner",member);
  await assert.rejects(helper.commercialToolOwner(),/Role denied/);
  h.set("x-docked-owner",owner); h.set("cookie","unrelated=fixture");
  await assert.rejects(helper.commercialToolOwner(),/Role denied/);
  h.delete("cookie"); h.set("origin","https://fixture.invalid");
  await assert.rejects(helper.commercialToolOwner(),/Role denied/);
});

test("quick owner dashboard totals registrations, AUD charges and refunds and retains pack awards on a reporting failure", async () => {
  let days: unknown = [{day:"2026-12-06",customers:2,sales:1900,refunds:0},{day:"2026-12-07",customers:3,sales:700,refunds:150}];
  const page = await load("src/components/owner-quick-dashboard.tsx", {
    "./account-navigation": {OwnerViewSwitch:()=>null,LogoutControls:()=>null}, "./startup-loading": {StartupReady:()=>null},
    "@/server/db": {db:()=>({begin:async(fn:any)=>fn(async()=>[{days}])})},
  },{DOCKED_HOSTED_PRODUCTION:"true",SITE_URL:"https://docked.com.au"});
  const {renderToStaticMarkup} = nativeRequire("react-dom/server");
  const render = async()=>renderToStaticMarkup(await page.OwnerQuickDashboard({period:"7",who:{user:{id:owner},sessionId:session,aal:"aal2"}}));
  let html = await render();
  assert.ok(html.includes("New registrations</dt><dd>5</dd>"));
  assert.ok(html.includes("$26.00")); assert.ok(html.includes("$1.50"));
  days = [{day:"2026-12-07",customers:0,sales:0,refunds:0}];
  assert.ok((await render()).includes("$0.00"));
  days = null; html = await render();
  assert.ok(html.includes("temporarily unavailable")); assert.ok(!html.includes("$0.00"));
  assert.ok(html.includes('href="/admin/pack-awards"'));
  assert.ok(html.includes('href="https://staff.docked.com.au/admin/operations"'));
});

test("owner period shows total app opens, including zero, independently of purchase-report availability", async () => {
  let opens: number | null = 12;
  let range: string[] = [];
  const page = await load("src/components/owner-quick-dashboard.tsx", {
    "./account-navigation": {OwnerViewSwitch:()=>null,LogoutControls:()=>null},
    "./startup-loading": {StartupReady:()=>null},
    "@/server/db": {db:()=>({begin:async()=>null})},
    "@/server/native-app-opens": {
      appOpenTrackingStart:()=>new Date("2020-01-01T00:00:00Z"),
      countNativeOpens:async (...dates: string[])=>{
        range=dates;
        if(opens === null) throw Error("unavailable");
        return opens;
      },
    },
  });
  const {renderToStaticMarkup} = nativeRequire("react-dom/server");
  const render = async(period:string)=>renderToStaticMarkup(await page.OwnerQuickDashboard({
    period,who:{user:{id:owner},sessionId:session,aal:"aal2"},
  }));
  assert.match(await render("today"), /App opens<\/dt><dd>12<\/dd>/);
  assert.equal(range[0],range[1]);
  opens=0;
  for (const days of [7,30]) {
    assert.match(await render(String(days)),/App opens<\/dt><dd>0<\/dd>/);
    assert.equal((Date.parse(range[1])-Date.parse(range[0]))/86_400_000+1,days);
  }
  opens=null;
  assert.match(await render("today"),/App opens<\/dt><dd class="is-unavailable">Unavailable<\/dd>/);
});

test("native app open endpoint checks mobile client, privacy, sign-in, origin, payload and throttling", async () => {
  const calls: string[] = [];
  let signedIn = true, allowed = true, consented: boolean | null = true;
  const answers: unknown[][] = [];
  const api = await load("src/app/api/analytics/native-opens/route.ts", {
    "@/server/auth": {
      requireIdentity:async()=>{if(!signedIn) throw Error("signed out"); return {user:{id:member}};},
      sameOrigin:(r:Request)=>r.headers.get("origin")==="https://docked.test",
    },
    "@/server/db": {rateLimit:async()=>allowed},
    "@/server/native-app-opens": {
      appOpenTrackingStart:()=>new Date(),
      openPreference:async()=>consented,
      setOpenPreference:async(...args:unknown[])=>answers.push(args),
      recordNativeOpen:async(user:string,id:string)=>calls.push(user + "/" + id),
    },
  });
  const request=(method:string,extra:Record<string,string>={},id:string=session)=>
    new Request("https://docked.test/api/analytics/native-opens",{method,
      headers:{"user-agent":"DockedIOS","origin":"https://docked.test","content-type":"application/json",...extra},
      ...(method==="POST" && {body:JSON.stringify({openId:id})})});
  assert.equal((await (await api.GET(request("GET"))).json()).enabled,true);
  consented=false;
  assert.equal((await (await api.GET(request("GET"))).json()).enabled,false);
  const deniedHeaders: Record<string,string>[] = [
    {"user-agent":"Mozilla Chrome"},{dnt:"1"},{"sec-gpc":"1"},{origin:"https://elsewhere.test"},
  ];
  for(const extra of deniedHeaders) {
    assert.equal((await api.POST(request("POST",extra))).status,403);
  }
  assert.equal((await api.POST(request("POST",{},"bad-id"))).status,400);
  signedIn=false;
  assert.equal((await api.POST(request("POST"))).status,401);
  signedIn=true; allowed=false;
  assert.equal((await api.POST(request("POST"))).status,429);
  assert.equal(calls.length,0);
  allowed=true; consented=true;
  assert.equal((await api.POST(request("POST",{"user-agent":"Mozilla (Linux; Android 15; wv)"}))).status,204);
  assert.deepEqual(calls,[member + "/" + session]);
  consented=null;
  assert.deepEqual(await (await api.GET(request("GET"))).json(),{enabled:false,promptFor:member});
  consented=false;
  assert.deepEqual(await (await api.GET(request("GET"))).json(),{enabled:false});
  const put=(payload:object,headers:Record<string,string>={})=>api.PUT(new Request("https://docked.test/api/analytics/native-opens",
    {method:"PUT",headers:{"user-agent":"DockedIOS",origin:"https://docked.test","content-type":"application/json",...headers},body:JSON.stringify(payload)}));
  assert.equal((await put({member:owner,enabled:false})).status,409);
  assert.equal((await put({member,enabled:true})).status,400);
  assert.equal((await put({member,enabled:false,openId:session})).status,400);
  assert.equal((await put({member,enabled:false},{origin:"https://elsewhere.test"})).status,403);
  assert.equal((await put({member,enabled:false},{dnt:"1"})).status,403);
  signedIn=false;
  assert.deepEqual(await (await api.GET(request("GET"))).json(),{enabled:false});
  assert.equal((await put({member,enabled:false})).status,401);
  signedIn=true; allowed=false;
  assert.equal((await put({member,enabled:false})).status,429);
  allowed=true;
  assert.equal(answers.length,0);
  assert.equal((await put({member,enabled:false})).status,204);
  assert.equal((await put({member,enabled:true,openId:session})).status,204);
  assert.deepEqual(JSON.parse(JSON.stringify(answers)),[[member,false,{}],[member,true,{openId:session}]]);
});

test("sharing preference shows its saved state and only the signed-in member can change it", async () => {
  let actor = member, enabled = false;
  const settings = await load("src/components/native-open-preference.tsx", {
    "@/server/auth":{requireAccountIdentity:async()=>({user:{id:actor}})},
    "@/server/db":{rateLimit:async()=>true},
    "@/server/native-app-opens":{
      appOpenTrackingStart:()=>new Date(),openPreference:async()=>enabled,
      setOpenPreference:async(id:string,value:boolean)=>{assert.equal(id,member);enabled=value;},
    },
    "next/navigation":{redirect:(url:string)=>{throw Error(url);}},
  });
  const form = async()=>{
    const section=await settings.NativeOpenPreference({member});
    return section.props.children.find((child:{type?:string})=>child && child.type==="form");
  };
  actor=owner;
  await assert.rejects((await form()).props.action(),/appOpens=error/);
  assert.equal(enabled,false);
  actor=member;
  await assert.rejects((await form()).props.action(),/appOpens=saved/);
  assert.equal(enabled,true);
  await assert.rejects((await form()).props.action(),/appOpens=saved/);
  assert.equal(enabled,false);
});
