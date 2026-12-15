import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { handover } from "../../scripts/dynasty-deck-handover.mjs";
import { stage } from "../../scripts/stage-dynasty-deck.mjs";
import { productName } from "../../src/brand/customer-brand";
import { customerVerification } from "../../src/core/customer-verification";
import { recoveryRequest } from "../../src/core/auth-recovery";
import { invitationRequest } from "../../src/core/auth-invitation";
import { messagesFor } from "../../supabase/functions/docked-auth-email/mail.mjs";
import { authenticationLink } from "../../supabase/functions/docked-auth-email/presentation.mjs";
import { invitationMessage } from "../../supabase/functions/docked-auth-email/friend-invitation.mjs";

const candidate = stage();
function checkSignupButton(html: string) {
  const css = readFileSync("src/components/signup-panel.css", "utf8");
  const gradient = css.match(/\.signup-panel \.button\s*\{[^}]*background:\s*(linear-gradient\([^)]+\))/)?.[1];
  assert.ok(gradient);
  assert.ok(html.includes("background-image:" + gradient));
  assert.ok(html.includes("background-color:#0751e5;"));
  assert.doesNotMatch(html, /#1a2aff/i);
}
const email = (file: string) =>
  import(
    pathToFileURL(
      join(
        candidate,
        "email",
        "b",
        "supabase/functions/docked-auth-email",
        file,
      ),
    ).href
  );
const origin = "https://docked.com.au";
const payload = (action: string) => ({
  user: { email: "Docked@example.invalid", new_email: "other@example.invalid" },
  email_data: {
    site_url: origin,
    redirect_to: origin + "/auth/callback?next=/app/verified",
    email_action_type: action,
    token_hash: "Docked_" + "a".repeat(40),
    token_hash_new: "b".repeat(44),
  },
});

test("domain proof retains the current operator and changes the referral origin but preserves private auth data", async () => {
  const dir = stage(undefined, { futureOperator: true });
  const loadProof = (file: string) =>
    import(
      pathToFileURL(
        join(dir, "email", "b", "supabase/functions/docked-auth-email", file),
      ).href
    );
  const future = await loadProof("mail.mjs");
  const proof = await loadProof("presentation.mjs");
  for (const action of [
    "signup",
    "recovery",
    "invite",
    "magiclink",
    "email_change",
  ]) {
    const input = payload(action);
    if (action === "recovery")
      input.email_data.redirect_to =
        origin + "/auth/callback?next=/app/reset-password";
    const original = messagesFor(input, { allowInvites: true });
    const draft = future.messagesFor(input, { allowInvites: true });
    assert.equal(draft.length, original.length);
    for (const [i, message] of original.entries()) {
      const updated = draft[i];
      checkSignupButton(updated.body.content);
      assert.deepEqual(updated.toRecipients, message.toRecipients);
      assert.equal(
        proof.authenticationLink(updated.body).href,
        authenticationLink(message.body).href,
      );
      assert.match(
        updated.body.content,
        /Dynasty Deck Pty Ltd · ABN 74 705 005 830/,
      );
      assert.match(updated.body.content, /mailto:support@dynastydeck\.com/);
      assert.match(updated.body.content, /href="https:\/\/dynastydeck\.com"[^>]*>Dynasty Deck<\/a>/);
    }
  }
  const friends = await loadProof("friend-invitation.mjs");
  for (const sport of ["afl", "nrl", "nfl"]) {
    for (const customerOnly of [true, false]) {
      const job = {
        sport,
        customerOnly,
        email: "friend@example.invalid",
        token: "c".repeat(64),
        stop: "d".repeat(64),
        code: "DOCKED-2026",
      };
      const before = invitationMessage(job);
      const after = friends.invitationMessage(job);
      checkSignupButton(after.body.content);
      assert.deepEqual(after.toRecipients, before.toRecipients);
      assert.ok(after.body.content.includes(job.code));
      const links = (s: string) =>
        Array.from(s.matchAll(/href="([^"]+)"/g), (m) => m[1]);
      assert.deepEqual(
        links(after.body.content),
        links(before.body.content).map((x) =>
          x.replace("docked.com.au", "dynastydeck.com"),
        ),
      );
      assert.ok(after.body.content.includes("/app/signup?invite=" + job.token));
      assert.ok(
        after.body.content.includes("/referrals/unsubscribe?token=" + job.stop),
      );
    }
  }
});

test("each customer authentication message keeps every recipient and exact link, including both email change confirmations", async () => {
  const staged = await email("mail.mjs");
  const presentation = await email("presentation.mjs");
  for (const action of [
    "signup",
    "recovery",
    "invite",
    "magiclink",
    "email_change",
  ]) {
    const input = payload(action);
    if (action === "recovery")
      input.email_data.redirect_to =
        origin + "/auth/callback?next=/app/reset-password";
    const before = messagesFor(input, { allowInvites: true });
    const after = staged.messagesFor(input, { allowInvites: true });
    assert.equal(after.length, action === "email_change" ? 2 : 1);
    for (const [i, old] of before.entries()) {
      const message = after[i];
      assert.deepEqual(message.toRecipients, old.toRecipients);
      assert.equal(
        presentation.authenticationLink(message.body).href,
        authenticationLink(old.body).href,
      );
      assert.match(message.subject, /Dynasty Deck/);
      assert.match(message.body.content, /DYNASTY DECK/);
      assert.ok(message.body.content.includes("support@dynastydeck.com"));
      assert.deepEqual(message.replyTo, [{ emailAddress: { address: "support@dynastydeck.com" } }]);
    }
  }
  const bad = payload("signup");
  bad.email_data.redirect_to = "https://dynastydeck.com/auth/callback";
  assert.throws(() => staged.messagesFor(bad), /callback/);
});

test("original and staged invitation messages keep opaque signup and unsubscribe links, codes and reward options", async () => {
  const staged = await email("friend-invitation.mjs");
  for (const sport of ["afl", "nrl", "nfl"])
    for (const customerOnly of [true, false]) {
      const job = {
        sport,
        customerOnly,
        email: "member@example.invalid",
        token: "c".repeat(64),
        stop: "d".repeat(64),
        code: "DOCKED-2026",
      };
      const old = invitationMessage(job);
      const message = staged.invitationMessage(job);
      assert.match(message.subject, /DYNASTY DECK/);
      assert.ok(message.body.content.includes(job.code));
      assert.deepEqual(message.toRecipients, old.toRecipients);
      assert.equal(message.body.content, old.body.content);
      assert.deepEqual(message.replyTo, [{ emailAddress: { address: "support@dynastydeck.com" } }]);
    }
});

test("email landing pages keep old-host confirmation forms and require an action before consuming tokens", async () => {
  const staged = await email("mail.mjs");
  for (const [action, handler, path] of [
    ["signup", customerVerification, "/auth/verify"],
    ["recovery", recoveryRequest, "/auth/recovery"],
    ["invite", invitationRequest, "/auth/invite"],
  ] as const) {
    const message = staged.messagesFor(payload(action), {
      allowInvites: true,
    })[0];
    const url = authenticationLink(message.body);
    const deps = {
      enabled: true,
      siteUrl: origin,
      origin,
      verify: async (): Promise<never> => assert.fail("GET consumed a token"),
    };
    const response = await handler(new Request(url), deps);
    assert.equal(response.status, 200);
    const page = await response.text();
    assert.ok(page.includes(productName));
    assert.ok(page.includes('action="' + path + '"'));
    assert.ok(page.includes(payload(action).email_data.token_hash));
    assert.match(page, /method="post"/i);
    url.hostname = "dynastydeck.com";
    assert.equal((await handler(new Request(url), deps)).status, 403);
  }
});

test("native builds, cached fallback and web notifications keep their original technical identities", () => {
  const read = (part: string, file: string) =>
    readFileSync(join(candidate, part, "b", file), "utf8");
  const ios = read("mobile", "ios/App/App/Info.plist");
  const android = read("mobile", "android/app/src/main/res/values/strings.xml");
  assert.match(
    ios,
    /<key>CFBundleDisplayName<\/key>\s*<string>Dynasty Deck<\/string>/,
  );
  assert.match(android, /name="app_name">Dynasty Deck</);
  assert.ok(android.includes("au.com.docked.app"));
  assert.match(
    read("mobile", "ios/App/App/SceneDelegate.swift"),
    /Opening Dynasty Deck…/,
  );
  assert.match(
    read("mobile", "android/app/src/storeInternal/res/values/strings.xml"),
    /name="app_name">Dynasty Deck</,
  );
  assert.match(
    read("mobile", "android/app/src/debug/res/values/strings.xml"),
    /name="app_name">Dynasty Deck Preview</,
  );
  assert.match(
    read("browser", "public/brand/docked/offline.html"),
    /Offline \| Dynasty Deck/,
  );
  const push = read("browser", "public/sw.js");
  assert.ok(push.includes("New Dynasty Deck trade message"));
  assert.ok(push.includes('"/brand/docked/offline.html"'));
});

const { redirects, review } = handover(candidate);
test("a pending company creates no replacement operator or terms", () => {
  assert.equal(review.proposedCompanyLine, null);
  assert.ok(review.outstanding.includes("registeredName"));
  assert.throws(() => handover(candidate, { abn: "invalid" }));
  assert.throws(() => handover(candidate, { apiKey: "invalid" }));
  assert.equal(redirects.proposed.length, 4);
  assert.ok(
    redirects.proposed.every(
      (url: string) => new URL(url).origin === "https://dynastydeck.com",
    ),
  );
});

test("offline future website rehearsal keeps each signup, reset and invitation on its own origin", async () => {
  const future = await import(
    pathToFileURL(join(candidate, "future-host.fixture.mjs")).href
  );
  const current = await email("mail.mjs");
  const primary = redirects.primary;
  for (const [host, worker, other] of [
    [primary, future, origin],
    [origin, current, primary],
  ] as const) {
    for (const callback of host === primary
      ? redirects.proposed
      : redirects.keep) {
      const example = payload("signup");
      example.email_data.site_url = host;
      example.email_data.redirect_to = callback;
      assert.equal(
        authenticationLink(worker.messagesFor(example)[0].body).origin,
        host,
      );
      example.email_data.redirect_to = other + "/auth/callback";
      assert.throws(() => worker.messagesFor(example), /callback/);
    }
    for (const [action, handler, landing] of [
      ["signup", customerVerification, "/app/verified"],
      ["recovery", recoveryRequest, "/app/reset-password"],
      ["invite", invitationRequest, "/app/reset-password"],
    ] as const) {
      const input = payload(action);
      input.email_data.site_url = host;
      input.email_data.redirect_to =
        host +
        "/auth/callback" +
        (action === "signup"
          ? "?next=/app/verified"
          : action === "recovery"
            ? "?next=/app/reset-password"
            : "");
      const url = authenticationLink(
        worker.messagesFor(input, { allowInvites: true })[0].body,
      );
      assert.equal(url.origin, host);
      const seen: string[] = [];
      const deps = {
        siteUrl: host,
        origin: host,
        enabled: true,
        verify: async (token: string) => {
          seen.push(token);
          return "confirmed" as const;
        },
      };
      const page = await handler(new Request(url), deps);
      assert.equal(page.status, 200);
      const html = await page.text();
      const fields = new URLSearchParams();
      for (const [, name, value] of html.matchAll(
        /<input type="hidden" name="([^"]+)" value="([^"]+)"/g,
      ))
        fields.set(name, value);
      assert.equal(fields.get("type"), action);
      const post = (from: string) =>
        handler(
          new Request(new URL(url.pathname, host), {
            method: "POST",
            headers: { origin: from },
            body: fields,
          }),
          deps,
        );
      assert.equal((await post(other)).status, 403);
      assert.deepEqual(seen, []);
      const ok = await post(host);
      assert.equal(ok.status, 303);
      assert.equal(ok.headers.get("location"), host + landing);
      assert.deepEqual(seen, [input.email_data.token_hash]);
    }
  }
});
