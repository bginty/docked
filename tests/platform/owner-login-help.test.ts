import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";

test("owner login help uses the eligible member address and never returns a link", async () => {
  const owner = "99999999-9999-4999-8999-999999999999";
  const member = "11111111-1111-4111-8111-111111111111";
  const account = "fixture@example.invalid";
  const sent: unknown[] = [];
  const audits: unknown[] = [];
  const env = {
    DOCKED_STAFF_TOOLS_OWNER_IDS: owner,
    DOCKED_HOSTED_PRODUCTION: "true",
    SITE_URL: "https://docked.com.au",
  };
  let aal = "aal2",
    allowed = true,
    verified = false,
    available = true,
    fail = false;
  const sql = Object.assign(
    async (_: TemplateStringsArray, ...params: unknown[]) => {
      audits.push(params);
    },
    {
      begin: async (work: (
        tx: (query: TemplateStringsArray, ...values: unknown[]) => Promise<{ address: string }[]>,
      ) => Promise<unknown>) =>
        work(async (s: TemplateStringsArray, ...values: unknown[]) => {
          if (!s.join("").includes("private.crm_reveal_email")) return [];
          return values[0] === member && values[1] === verified
            ? [{ address: account }]
            : [];
        }),
    },
  );
  const stubs: Record<string, unknown> = {
    "@/server/commercial-tool-owner": {
      commercialToolOrigin: () => true,
      commercialToolOwner: async () => ({
        user: { id: owner },
        aal,
        sessionId: "sample",
      }),
    },
    "@/server/db": { db: () => sql, rateLimit: async () => allowed },
    "@/core/customer-email-readiness": {
      customerEmailEnabled: () => available,
    },
    "@supabase/supabase-js": {
      createClient: () => ({
        auth: {
          resend: async (request: unknown) => {
            sent.push(request);
            return { error: null };
          },
          resetPasswordForEmail: async (email: string, options: unknown) => {
            sent.push([email, options]);
            return { error: fail ? { status: 429 } : null };
          },
        },
      }),
    },
  };
  const out = await build({
    entryPoints: ["src/app/api/admin/login-help/route.ts"],
    bundle: true,
    platform: "node",
    packages: "external",
    format: "cjs",
    write: false,
    plugins: [
      {
        name: "stubs",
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
  const local = createRequire(import.meta.url);
  const mod = { exports: {} as { POST: (r: Request) => Promise<Response> } };
  vm.runInNewContext(out.outputFiles[0].text, {
    module: mod,
    exports: mod.exports,
    process: { env },
    Request,
    Response,
    Buffer,
    TextDecoder,
    TextEncoder,
    URL,
    require: (n: string) => stubs[n] ?? local(n),
  });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    mod.exports.POST(
      new Request("https://docked.com.au/api/admin/login-help", {
        method: "POST",
        headers: {
          origin: "https://staff.docked.com.au",
          authorization: "Bearer fixture",
          "x-docked-owner": owner,
          "content-type": "application/json",
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  const resend = { kind: "verification", member },
    recover = { kind: "recovery", member };
  assert.equal(
    (await post(resend, { origin: "https://example.invalid" })).status,
    403,
  );
  assert.equal((await post(resend, { "x-docked-owner": "wrong" })).status, 403);
  assert.equal((await post(resend, { cookie: "session=test" })).status, 403);
  assert.equal((await post({ ...resend, member: owner })).status, 403);
  assert.equal(
    (await post({ ...resend, email: "other@example.invalid" })).status,
    400,
  );
  assert.equal((await post(recover)).status, 409);
  aal = "aal1";
  assert.equal((await post(resend)).status, 403);
  aal = "aal2";
  allowed = false;
  assert.equal((await post(resend)).status, 429);
  allowed = true;
  available = false;
  assert.equal((await post(resend)).status, 403);
  available = true;
  assert.equal(sent.length, 0);
  const result = await post(resend);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true });
  verified = true;
  assert.equal((await post(resend)).status, 409);
  assert.equal((await post(recover)).status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
    {
      type: "signup",
      email: account,
      options: {
        emailRedirectTo:
          "https://docked.com.au/auth/callback?next=/app/verified",
      },
    },
    [
      account,
      {
        redirectTo:
          "https://docked.com.au/auth/callback?next=/app/reset-password",
      },
    ],
  ]);
  assert.deepEqual(audits, [
    [owner, "crm.verification_requested", member],
    [owner, "crm.recovery_requested", member],
  ]);
  fail = true;
  assert.equal((await post(recover)).status, 429);
});
