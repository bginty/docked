import assert from "node:assert/strict";
import test from "node:test";
import {
  runScheduledScores,
  validScoreCron,
} from "../../src/server/gridiron-scheduled";

test("only the scheduled GET is accepted, with no round override", () => {
  const secret = "x".repeat(32);
  const path = "https://example.invalid/api/gridiron-scores/scheduled";
  const auth = { authorization: "Bearer " + secret };
  const req = (headers = {}, method = "GET", query = "") =>
    new Request(path + query, { method, headers });
  assert.equal(validScoreCron(req(auth), secret), true);
  assert.equal(validScoreCron(req(auth)), false);
  assert.equal(validScoreCron(req(), secret), false);
  assert.equal(validScoreCron(req(auth), "y".repeat(32)), false);
  assert.equal(
    validScoreCron(req({ ...auth, origin: "https://example.invalid" }), secret),
    false,
  );
  assert.equal(
    validScoreCron(
      req({ ...auth, "x-forwarded-authorization": "anything" }),
      secret,
    ),
    false,
  );
  assert.equal(validScoreCron(req(auth, "POST"), secret), false);
  assert.equal(validScoreCron(req(auth, "GET", "?week=14"), secret), false);
});

test("idle, manual cooldown and empty teams do not contact the provider", async () => {
  for (const state of ["idle", "cooldown", "no-round", "no-targets"] as const) {
    const outcome = await runScheduledScores(
      {
        claim: async () => ({ state }),
        finish: async () => assert.fail("unexpected write"),
      },
      async () => assert.fail("unexpected download"),
    );
    assert.deepEqual(outcome, { state });
  }
});
