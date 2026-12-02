import { test } from "node:test";
import assert from "node:assert/strict";
import { passwordResetFailure } from "../../src/core/auth-policy";
import { signupFailure, validNewPassword } from "../../src/core/member-password";

test("new member passwords need six characters, a letter and a number", () => {
  for (const choice of ["J3f8xZ", "twig9!", "Mosaic7 river!!"])
    assert.equal(validNewPassword(choice), true);
  for (const choice of ["abcd7", "words!", "987654"])
    assert.equal(validNewPassword(choice), false);
});

test("a breached signup password tells the member to choose another immediately", () => {
  const failure = signupFailure({ code: "weak_password", reasons: ["pwned"] });
  assert.equal(failure.status, 422);
  assert.match(failure.error, /Choose a different password/);
  assert.match(signupFailure({ message: "Password is known to be weak and easy to guess." }).error, /different password/);
  assert.equal(signupFailure({ status: 429 }).status, 429);
});

test("actual recovery MFA denial asks for existing factor without replacing the email/session", () => {
  const message = passwordResetFailure({ code: "insufficient_aal" });
  assert.match(message, /existing authenticator at \/mfa/);
  assert.match(message, /do not need another recovery email/);
  assert.doesNotMatch(message, /invalid|expired|enrol/i);
});
test("password policy failures do not falsely expire a valid recovery session", () => {
  assert.match(passwordResetFailure({ code: "same_password" }), /different/);
  assert.match(passwordResetFailure({ code: "weak_password" }), /stronger/);
});
test("unclassified provider failures remain unconfirmed and do not expose raw details", () => {
  assert.match(
    passwordResetFailure({ code: "unexpected_failure" }),
    /not confirmed/,
  );
  assert.match(
    passwordResetFailure({ name: "AuthSessionMissingError" }),
    /session is unavailable/,
  );
  assert.doesNotMatch(
    passwordResetFailure({ code: "unexpected_failure" }),
    /expired|unexpected_failure/,
  );
});
