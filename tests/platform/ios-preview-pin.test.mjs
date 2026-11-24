import test from "node:test";
import assert from "node:assert/strict";
import { previewPin, readShippingReviewPin, reviewOrigin } from "../../scripts/ios-preview-pin.mjs";

const deployment = {
  id: "dpl_fixture", projectId: "prj_C3thcg7PjP1Bnn4kR3rk4oRFegYR",
  team: { id: "team_tf6xweKKyVCj9bTppUKttJ4l" }, name: "docked-preview", readyState: "READY",
  target: null, url: "docked-preview-abc123xyz-briant-s-projects.vercel.app",
};
const origin = "https://" + deployment.url;
test("QA accepts the exact immutable URL in Docked's verified Preview project record", () => {
  assert.deepEqual(previewPin(deployment, deployment.id, origin), { origin, deploymentId: deployment.id });
  assert.deepEqual(previewPin({ ...deployment, team: undefined, ownerId: deployment.team.id }, deployment.id, origin), { origin, deploymentId: deployment.id });
});
test("shipping checks Vercel alias ownership and an unauthenticated first-party deployment proof", async (t) => {
  const priorToken = process.env.VERCEL_TOKEN;
  process.env.VERCEL_TOKEN = "unit-only";
  t.after(() => { if (priorToken === undefined) delete process.env.VERCEL_TOKEN; else process.env.VERCEL_TOKEN = priorToken; });
  let deploymentAtAlias = deployment.id, advertised = deployment.id, proofOrigin = reviewOrigin;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(opts.redirect, "error");
    const u = new URL(url);
    if (u.origin === "https://api.vercel.com") {
      assert.equal(opts.headers.Authorization, "Bearer unit-only");
      assert.equal(u.searchParams.get("teamId"), deployment.team.id);
      if (u.pathname === "/v13/deployments/" + deployment.id) return Response.json(deployment);
      assert.equal(u.pathname, "/v4/aliases/apple-review.docked.com.au");
      return Response.json({ alias: "apple-review.docked.com.au", deploymentId: deploymentAtAlias });
    }
    assert.equal(u.href, reviewOrigin + "/.well-known/docked-apple-review");
    assert.equal(opts.headers, undefined);
    return Response.json({ version: 1, origin: proofOrigin, deployment: advertised, environment: "sandbox" });
  });
  assert.deepEqual(await readShippingReviewPin(deployment.id), { origin: reviewOrigin, deploymentId: deployment.id });
  deploymentAtAlias = "dpl_other";
  await assert.rejects(readShippingReviewPin(deployment.id));
  deploymentAtAlias = deployment.id;
  advertised = "dpl_other";
  await assert.rejects(readShippingReviewPin(deployment.id));
  advertised = deployment.id;
  proofOrigin = "https://docked.com.au";
  await assert.rejects(readShippingReviewPin(deployment.id));
});
test("QA rejects aliases, another account, non-ready builds and mismatched deployment identity", () => {
  for (const overrides of [{ projectId: "another" }, { team: { id: "another" } }, { ownerId: "another" }, { id: "dpl_other" },
    { name: "another" }, { target: "production" }, { readyState: "BUILDING" }, { target: undefined },
    { url: "docked-preview-s24-briant-ginty.vercel.app" }]) {
    assert.throws(() => previewPin({ ...deployment, ...overrides }, deployment.id, origin));
  }
  for (const bad of [origin + "/", origin + ":443", origin + "/app", origin + "?a=1", origin + "#foo",
    "https://docked.com.au", "https://*.vercel.app", "https://another.vercel.app",
    origin.replace("https://", "https://user@"), origin.replace("https:", "http:")]) {
    assert.throws(() => previewPin(deployment, deployment.id, bad));
  }
});
