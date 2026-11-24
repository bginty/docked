import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const preview = JSON.parse(readFileSync(new URL("../config/hosted-preview.json", import.meta.url), "utf8"));

// Called only by the explicit QA preparation. Vercel's authenticated deployment
// record supplies the immutable host; a friendly alias cannot select a destination.
export function previewPin(deployment, id, origin) {
  assert.match(id, /^dpl_[a-zA-Z0-9]+$/);
  assert.equal(deployment.id, id);
  assert.equal(deployment.projectId, preview.projectId);
  assert.equal(deployment.team?.id ?? deployment.ownerId, preview.teamId);
  if (deployment.ownerId !== undefined) assert.equal(deployment.ownerId, preview.teamId);
  assert.equal(deployment.name, preview.projectName);
  assert.equal(deployment.readyState, "READY");
  assert(deployment.target === null || deployment.target === "preview");
  assert.match(deployment.url, /^docked-preview-[a-z0-9]+-briant-s-projects\.vercel\.app$/);
  assert.equal(origin, "https://" + deployment.url);
  return { deploymentId: id, origin };
}

export const reviewOrigin = "https://apple-review.docked.com.au";
async function vercel(route) {
  assert(process.env.VERCEL_TOKEN, "Supply the authorised Vercel metadata token in the build environment");
  const url = new URL(route, "https://api.vercel.com");
  url.searchParams.set("teamId", preview.teamId);
  const res = await fetch(url, {
    headers: { Authorization: "Bearer " + process.env.VERCEL_TOKEN },
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  assert(res.ok, "Vercel Preview deployment lookup failed: " + res.status);
  return res.json();
}
export async function readPreviewPin(id, origin) {
  assert.match(id ?? "", /^dpl_[a-zA-Z0-9]+$/);
  return previewPin(await vercel("/v13/deployments/" + id), id, origin);
}
export async function readShippingReviewPin(id) {
  assert.match(id ?? "", /^dpl_[a-zA-Z0-9]+$/);
  const deployment = await vercel("/v13/deployments/" + id);
  previewPin(deployment, id, "https://" + deployment.url);
  const alias = await vercel("/v4/aliases/apple-review.docked.com.au");
  assert.equal(alias.alias, "apple-review.docked.com.au");
  assert.equal(alias.deploymentId ?? alias.deployment?.id, id);
  const res = await fetch(reviewOrigin + "/.well-known/docked-apple-review", {
    redirect: "error", signal: AbortSignal.timeout(12000), cache: "no-store",
  });
  assert(res.ok, "Apple Sandbox host failed its public readiness check");
  const proof = await res.json();
  assert.deepEqual(proof, { version: 1, environment: "sandbox", origin: reviewOrigin, deployment: id });
  return { deploymentId: id, origin: reviewOrigin };
}
