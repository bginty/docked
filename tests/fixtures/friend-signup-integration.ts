import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { compileFunction } from "node:vm";
import { randomUUID } from "node:crypto";
import { transformSync } from "esbuild";
import { chromium } from "@playwright/test";
import type { Sql } from "postgres";
import { bundleCommunityFixture } from "./bundle-community";

// Isolate external auth and email. Execute the real signup request handler, consent writes and
// invitation validation using the same disposable database as the allocation worker.
export async function signupJourney(
  admin: Sql,
  versions: { terms: string; privacy: string },
) {
  const origin = "https://referral.test";
  const local = createRequire(path.resolve("package.json"));
  const core = (name: string) => local(path.resolve("src/core/" + name));
  const dbAdapters = {
    db: () => admin,
    rateLimit: async () => true,
    rateLimitStatus: async () => ({ allowed: true }),
  };
  const referral = core("referral-rewards");
  const readiness = core("auth-readiness");
  const adapter: Record<string, unknown> = {
    "@/server/auth": {
      sameOrigin: (r: Request) => r.headers.get("origin") === origin,
      authClient: async () => ({
        auth: {
          async signUp({ email }: { email: string }) {
            const id = randomUUID();
            await admin`insert into auth.users(id,email,created_at) values(${id},${email},clock_timestamp())`;
            return {
              data: { user: { id, identities: [{ id }] } },
              error: null,
            };
          },
        },
      }),
    },
    "@/server/db": dbAdapters,
    "@/server/config": {
      config: () => ({
        auth: true,
        database: true,
        production: true,
        registration: true,
        siteUrl: origin,
      }),
    },
    "@/server/analytics": { recordAnalytics: async () => {} },
    "@/core/auth-readiness": {
      ...readiness,
      currentConsentVersions: () => versions,
    },
    "@/core/public-customer": {
      ...core("public-customer"),
      publicCustomersEnabled: () => true,
    },
    "@/core/referral-rewards": {
      ...referral,
      referralProgramEnabled: () => true,
    },
    "@/core/auth-relations": { authUsersRelation: () => "auth.users" },
  };
  function endpoint(file: string): (req: Request) => Promise<Response> {
    const output: Record<string, unknown> = {};
    const result = transformSync(readFileSync(file, "utf8"), {
      format: "cjs",
      loader: "ts",
    });
    const resolve = (id: string) => {
      if (Object.hasOwn(adapter, id)) return adapter[id];
      if (id === "@/server/signup-profile")
        return local(path.resolve("src/server/signup-profile.ts"));
      if (id.startsWith("@/server/")) return {}; // unused login, password recovery and beta handlers
      if (id.startsWith("@/core/")) return core(id.slice(7));
      return local(id);
    };
    const module = { exports: output };
    compileFunction(result.code, ["require", "module", "exports"])(
      resolve,
      module,
      output,
    );
    return module.exports.POST as (req: Request) => Promise<Response>;
  }
  const register = endpoint("src/app/api/auth/route.ts"),
    validate = endpoint("src/app/api/referrals/validate/route.ts");
  const post = (url: string, body: unknown) =>
    new Request(origin + url, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  await admin.unsafe(`alter table private.feature_flags add column if not exists key text;
    insert into private.feature_flags(key,enabled) values('registration',true);
    create table if not exists public.notification_preferences(user_id uuid primary key,digest text,education boolean,edge_alerts boolean);
    create table if not exists private.social_handle_history(handle text primary key);
    create schema if not exists public_gameplay;
    create or replace function public_gameplay.signup_allowed(text,text,text,text) returns boolean language sql as $$select $1='AU' and $2='NSW'$$;`);
  const browser =
    process.env.DOCKED_REFERRAL_BROWSER === "1"
      ? await chromium.launch({
          channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL ?? "msedge",
        })
      : null;
  const entry = "tests/fixtures/community-demo.tsx";
  const script =
    browser &&
    (await bundleCommunityFixture(entry, {
      [path.resolve(entry)]: `
    import {createRoot} from "react-dom/client";
    import {AppAuthForm} from "@/components/app-auth-forms";
    import {EnvironmentProvider} from "@/components/environment-context";
    createRoot(document.getElementById("root")).render(<EnvironmentProvider value={{publicCustomer:true,accountConfigured:true,registrationAvailable:true,emailAvailable:true}}>
      <AppAuthForm mode="signup" friendPacks {...window.signupProps}/></EnvironmentProvider>);`,
    }));
  return {
    close: async () => browser?.close(),
    async submit(
      method: string,
      code: string,
      email: string,
      token?: string,
    ): Promise<ReturnType<typeof randomUUID>> {
      const fields = {
        action: "signup",
        app: true,
        country: "AU",
        state: "NSW",
        age: true,
        terms: true,
        privacy: true,
        email,
        username: "guest_" + method,
        password: "ExampleWalks!95109",
        referralCode: code,
        referralMethod: method === "email" ? "link" : method,
        referralCampaign: "friend-standard-nine",
        referralSport: "nfl",
        referralToken: token,
      };
      if (token) {
        const mismatch = await register(
          post("/api/auth", {
            ...fields,
            email: "wrong@referral-fixture.test",
          }),
        );
        assert.equal(mismatch.status, 400);
        assert.equal(
          (
            await admin`select id from auth.users where email='wrong@referral-fixture.test'`
          ).length,
          0,
        );
      }
      let output: Response;
      if (!browser) output = await register(post("/api/auth", fields));
      else {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
        });
        try {
          await page.route("**/*", async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (url.pathname === "/fixture.js")
              return route.fulfill({
                contentType: "application/javascript",
                body: script!,
              });
            if (
              url.pathname === "/api/auth" ||
              url.pathname === "/api/referrals/validate"
            ) {
              const source = post(url.pathname, route.request().postDataJSON());
              const result = await (
                url.pathname === "/api/auth" ? register : validate
              )(source);
              return route.fulfill({
                status: result.status,
                contentType: "application/json",
                body: await result.text(),
              });
            }
            const context = url.searchParams.has("invite")
              ? (
                  await admin`select * from private.friend_invitation_context(${url.searchParams.get("invite")})`
                )[0]
              : null;
            const props = {
              referralCode: context?.code ?? url.searchParams.get("ref") ?? "",
              referralToken: context
                ? url.searchParams.get("invite")
                : undefined,
              referralSport:
                context?.sport ?? url.searchParams.get("sport") ?? "afl",
            };
            return route.fulfill({
              contentType: "text/html",
              body:
                '<div id="root"></div><script>window.signupProps=' +
                JSON.stringify(props).replaceAll("<", "\\u003c") +
                '</script><script src="/fixture.js"></script>',
            });
          });
          await page.goto(
            origin +
              "/app/signup" +
              (token
                ? "?invite=" + token
                : method === "link"
                  ? "?" +
                    new URLSearchParams({
                      ref: code,
                      campaign: "friend-standard-nine",
                      sport: "nfl",
                    })
                  : ""),
          );
          if (method === "code")
            await page.getByLabel("Referral code (optional)").fill(code);
          for (const name of ["username", "email", "password"] as const)
            await page.locator('input[name="' + name + '"]').fill(fields[name]);
          await page
            .locator('input[name="confirmPassword"]')
            .fill(fields.password);
          await page.locator("[name=state]").selectOption("NSW");
          await page.locator("[name=referralSport]").selectOption("nfl");
          await page.getByText("Referral applied.", { exact: false }).waitFor();
          for (const box of await page
            .locator("input[type=checkbox][required]")
            .all())
            await box.check();
          const response = page.waitForResponse(
            (r) => new URL(r.url()).pathname === "/api/auth",
          );
          await page.getByRole("button", { name: "Create account" }).click();
          const received = await response;
          output = new Response(await received.text(), {
            status: received.status(),
          });
        } finally {
          await page.close();
        }
      }
      const data = await output.json();
      assert.equal(output.status, 200, JSON.stringify(data));
      assert.equal(data.redirect, "/app/check-email?type=verification");
      const [user] =
        await admin`select u.id from auth.users u join public.profiles p on p.id=u.id where u.email=${email} and u.email_confirmed_at is null`;
      assert(user);
      return user.id as ReturnType<typeof randomUUID>;
    },
  };
}
