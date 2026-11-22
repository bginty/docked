import test from "node:test";
import assert from "node:assert/strict";
import { nativeRefreshAllowed, nativeSessionDestination } from "../../src/core/native-navigation";

test("initial and duplicate native connected notifications do not reload a page", () => {
  assert.equal(
    nativeRefreshAllowed("/fantasy/play", "network", undefined, true),
    false,
  );
  assert.equal(
    nativeRefreshAllowed("/fantasy/play", "network", true, true),
    false,
  );
  assert.equal(
    nativeRefreshAllowed("/fantasy/play", "network", false, false),
    false,
  );
  assert.equal(
    nativeRefreshAllowed("/fantasy/play", "network", false, true),
    true,
  );
  assert.equal(nativeRefreshAllowed("/fantasy/play", "resume"), true);
});

test("native resume and reconnection preserve authentication forms and MFA", () => {
  for (const path of [
    "/app/login",
    "/app/signup",
    "/app/reset-password",
    "/app/onboarding",
    "/mfa",
  ]) {
    assert.equal(nativeRefreshAllowed(path, "resume"), false, path);
    assert.equal(
      nativeRefreshAllowed(path, "network", false, true),
      false,
      path,
    );
  }
});

test("email link screens wait for a member action even with an existing Owner session", () => {
  for (const path of ["/auth/verify", "/auth/email-link-status"]) {
    for (const session of [
      { authenticated: true, ownerAccess: true },
      { authenticated: true, onboardingRequired: true },
      { authenticated: false },
    ]) {
      assert.equal(nativeSessionDestination(200, session, path), null);
    }
    assert.equal(nativeRefreshAllowed(path, "resume"), false);
    assert.equal(nativeRefreshAllowed(path, "network", false, true), false);
  }
  assert.equal(nativeSessionDestination(200, { authenticated: true, ownerAccess: true }, "/home"), "/admin/operations");
});
