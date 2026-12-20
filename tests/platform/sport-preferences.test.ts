import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createServerClient } from "@supabase/ssr";
import { build } from "esbuild";

const accountId = "92f8547c-f287-4b97-9f3c-e387f00a5a7c";
const otherId = "9c191781-20ce-4678-bddb-cfcf91e61bd9";
const origin = "http://localhost:3000";
const authUrl = "https://synthetic.invalid";
const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

// Exercise the actual route, identity checks, capabilities read and Supabase
// SSR client. Replace external Auth transport, database and request cookies.
test("sport preferences are account-scoped, capability-filtered and isolated from other account data", async () => {
  const result = await build({
    stdin: {
      contents: `export { POST } from "@/app/api/sport-preferences/route";
                 export { GET } from "@/app/api/public-gameplay/route";
                 export { sportsBetaNavigation } from "@/server/sports-private-beta";`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "synthetic-account",
        setup(b) {
          b.onResolve({ filter: /^(?:\.\/db|@\/server\/db)$/ }, () => ({
            path: "mock-db",
            external: true,
          }));
        },
      },
    ],
  });
  let signedIn = true;
  let privileged = false;
  let offline = false;
  let requestsAllowed = true;
  let allowed = ["nfl", "afl", "nrl"];
  let account = accountId;
  let writes = 0;
  let cookiesSet = 0;
  const metadata: Record<string, unknown> = { appearance: "light" };
  const token = () =>
    `test.${encode({ sub: account, session_id: otherId, aal: "aal1" })}.synthetic`;
  const cookies = () => ({
    getAll: () =>
      signedIn
        ? [
            {
              name: "sb-synthetic-auth-token",
              value:
                "base64-" +
                encode({
                  access_token: token(),
                  refresh_token: "unused",
                  expires_at: Math.floor(Date.now() / 1000) + 3600,
                  user: { id: account, user_metadata: {} },
                }),
            },
          ]
        : [],
    set: () => {
      cookiesSet++;
    },
  });
  const transport: typeof fetch = async (url, init) => {
    assert.equal(String(url), authUrl + "/auth/v1/user");
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      "Bearer " + token(),
    );
    if (init?.method === "PUT") {
      if (offline)
        return Response.json({ message: "unavailable" }, { status: 503 });
      const { data } = JSON.parse(String(init.body));
      assert.equal(account, accountId);
      assert.ok(
        Object.keys(data).every((key) =>
          ["dd_sport_pins", "dd_sport_recent"].includes(key),
        ),
      );
      Object.assign(metadata, data);
      writes++;
    }
    return Response.json({
      id: account,
      email_confirmed_at: "2026-01-01",
      phone: "+61400000000",
      phone_confirmed_at: "2026-01-01",
      user_metadata: account === accountId ? metadata : {},
    });
  };
  const sql = Object.assign(
    async (strings: TemplateStringsArray) => {
      const statement = strings.join("?");
      if (statement.includes("public.profiles"))
        return [
          {
            id: account,
            launch_transition: { allowed: true, commercialReady: true },
          },
        ];
      if (statement.includes("private.roles"))
        return privileged ? [{ role: "admin" }] : [];
      if (statement.includes("where id=? and user_id=?"))
        return [{ id: otherId }];
      if (statement.includes("set_config(")) return [];
      if (statement.includes("public_gameplay.capabilities()"))
        return [{ allowed }];
      assert.fail("Unexpected SQL " + statement);
    },
    {
      unsafe: (name: string) => name,
      begin: (run: (tx: unknown) => unknown) => run(sql),
    },
  );
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: authUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "synthetic",
    DOCKED_PUBLIC_CUSTOMERS: "true",
  };
  const native = createRequire(import.meta.url);
  type Handler = (request: Request) => Promise<Response>;
  const module = {
    exports: {} as {
      GET: Handler;
      POST: Handler;
      sportsBetaNavigation: () => Promise<unknown>;
    },
  };
  vm.runInNewContext(result.outputFiles[0].text, {
    module,
    exports: module.exports,
    process: { env },
    console,
    Buffer,
    Error,
    Request,
    Response,
    URL,
    TextDecoder,
    TextEncoder,
    require: (id: string) => {
      if (id === "mock-db")
        return { db: () => sql, rateLimit: async () => requestsAllowed };
      if (id === "server-only") return {};
      if (id === "next/headers") return { cookies };
      if (id === "@supabase/ssr")
        return {
          createServerClient: (
            url: string,
            key: string,
            options: Parameters<typeof createServerClient>[2],
          ) =>
            createServerClient(url, key, {
              ...options,
              global: { fetch: transport },
            }),
        };
      return native(id);
    },
  });
  const post = (patch: object, source = origin) =>
    module.exports.POST(
      new Request(origin + "/api/sport-preferences", {
        method: "POST",
        headers: { origin: source },
        body: JSON.stringify({ accountId, ...patch }),
      }),
    );
  const get = async () => {
    const response = await module.exports.GET(
      new Request(origin + "/api/public-gameplay"),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return (await response.json()).sportPreferences;
  };
  const defaults = { accountId, favourites: null, selected: null, recent: [] };
  assert.deepEqual(await get(), defaults);
  const select = { selected: "afl", recent: ["afl", "nfl"] };
  const pin = { previousFavourites: null, favourites: ["nrl", "nfl"] };
  assert.equal((await post(select, "https://foreign.invalid")).status, 403);
  signedIn = false;
  assert.equal((await post(select)).status, 401);
  signedIn = true;
  privileged = true;
  assert.equal((await post(select)).status, 403);
  privileged = false;
  requestsAllowed = false;
  assert.equal((await post(select)).status, 429);
  requestsAllowed = true;
  for (const patch of [
    { selected: "basketball" },
    { selected: "afl", recent: ["nfl"] },
    { ...pin, favourites: ["afl", "afl"] },
    { ...pin, favourites: ["nfl", "afl", "nrl", "nba"] },
    { ...select, user_metadata: { role: "owner" } },
    { selected: "x".repeat(1025) },
  ])
    assert.equal((await post(patch)).status, 400);
  assert.equal(writes, 0);

  assert.equal((await post(pin)).status, 200);
  const selected = await post(select);
  assert.equal(selected.status, 200);
  const expected = { accountId, favourites: pin.favourites, ...select };
  assert.deepEqual(await selected.json(), { sportPreferences: expected });
  // A separate SSR client with a fresh cookie still receives the saved values.
  assert.deepEqual(await get(), expected);
  assert.equal((await post(select)).status, 200);
  assert.equal(writes, 2);
  const stale = await post({ previousFavourites: null, favourites: [] });
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { sportPreferences: expected });
  account = otherId;
  assert.equal((await post(select)).status, 403);
  assert.deepEqual(await get(), { ...defaults, accountId: otherId });
  account = accountId;
  allowed = ["nfl", "afl"];
  assert.deepEqual(await get(), { ...expected, favourites: ["nfl"] });
  assert.equal((await post({ selected: "nrl" })).status, 403);
  assert.equal(
    (await post({ previousFavourites: ["nfl"], favourites: [] })).status,
    200,
  );
  allowed.push("nrl");
  assert.deepEqual(await get(), { ...expected, favourites: ["nrl"] });
  assert.equal(
    (await post({ previousFavourites: ["nrl"], favourites: [] })).status,
    200,
  );
  offline = true;
  assert.equal((await post({ selected: "nrl" })).status, 503);
  assert.deepEqual(await get(), { ...expected, favourites: [] });
  assert.equal(metadata.appearance, "light");
  assert.equal(cookiesSet, 0);
  // Metadata is editable. Forged entries cannot reveal a hidden sport.
  metadata.dd_sport_pins = ["basketball"];
  metadata.dd_sport_recent = ["football"];
  assert.deepEqual(await get(), defaults);
  env.DOCKED_PUBLIC_CUSTOMERS = "false";
  const beta = await module.exports.sportsBetaNavigation();
  assert.deepEqual(JSON.parse(JSON.stringify(beta)), {
    allowed: [],
    sportPreferences: defaults,
  });
});
