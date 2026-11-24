import test from "node:test";
import assert from "node:assert/strict";
import { appleReviewWindow } from "../../src/core/apple-review-window";

const now = Date.parse("2026-11-24T06:00:00Z"),
  member = "11bb1024-d3a1-4f2c-8ca3-c2188e02cd69";
const env = {
  VERCEL_ENV: "production",
  SITE_URL: "https://docked.com.au",
  DOCKED_APPLE_REVIEW_SANDBOX: "true",
  DOCKED_APPLE_REVIEW_MEMBER: member,
  DOCKED_APPLE_REVIEW_EMAIL: "reviewer@example.invalid",
  DOCKED_APPLE_REVIEW_START: new Date(now - 1000).toISOString(),
  DOCKED_APPLE_REVIEW_UNTIL: new Date(now + 3600000).toISOString(),
  DOCKED_APPLE_REVIEW_DATABASE_URL:
    "postgres://docked_apple_review.bckkllmndoxzpzdqrevb:fixture@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres",
};
test("Apple review requires explicit time-bounded admission and an exact isolated role and project", () => {
  assert.equal(appleReviewWindow({}, now), null);
  assert.equal(appleReviewWindow(env, now)?.member, member);
  const review = {
    ...env,
    DOCKED_APPLE_REVIEW_PURPOSE: "app-review",
    DOCKED_APPLE_REVIEW_UNTIL: new Date(now + 6 * 86400000).toISOString(),
  };
  assert.equal(appleReviewWindow(review, now)?.purpose, "app-review");
  assert.throws(() =>
    appleReviewWindow(
      { ...review, DOCKED_APPLE_REVIEW_PURPOSE: "attended" },
      now,
    ),
  );
  assert.throws(() =>
    appleReviewWindow(
      {
        ...review,
        DOCKED_APPLE_REVIEW_UNTIL: new Date(now + 8 * 86400000).toISOString(),
      },
      now,
    ),
  );
  for (const change of [
    { DOCKED_APPLE_REVIEW_PURPOSE: "other" },
    { SITE_URL: "https://other.invalid" },
    { VERCEL_ENV: "preview" },
    { DOCKED_APPLE_REVIEW_MEMBER: "missing" },
    { DOCKED_APPLE_REVIEW_START: new Date(now + 30000).toISOString() },
    { DOCKED_APPLE_REVIEW_UNTIL: new Date(now).toISOString() },
    { DOCKED_APPLE_REVIEW_START: new Date(now - 7200000).toISOString() },
    {
      DOCKED_APPLE_REVIEW_DATABASE_URL:
        env.DOCKED_APPLE_REVIEW_DATABASE_URL.replace(
          "docked_apple_review",
          "postgres",
        ),
    },
    {
      DOCKED_APPLE_REVIEW_DATABASE_URL:
        env.DOCKED_APPLE_REVIEW_DATABASE_URL.replace(
          "bckkllmndoxzpzdqrevb",
          "differentprojectrefx",
        ),
    },
    {
      DOCKED_APPLE_REVIEW_DATABASE_URL:
        env.DOCKED_APPLE_REVIEW_DATABASE_URL + "?sslmode=disable",
    },
    {
      DOCKED_APPLE_REVIEW_DATABASE_URL:
        env.DOCKED_APPLE_REVIEW_DATABASE_URL.replace(
          "supabase.com",
          "example.invalid",
        ),
    },
  ])
    assert.throws(() => appleReviewWindow({ ...env, ...change }, now));
});
