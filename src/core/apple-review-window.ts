import { z } from "zod";
import {
  assertIsolatedPublicPreview,
  firstPartyApplePreview,
} from "./isolated-public-preview.mjs";

type Env = Record<string, string | undefined>;
const previewProject = "bckkllmndoxzpzdqrevb";

export function appleFullPreview(env: Env, now = Date.now()) {
  if (env.DOCKED_APPLE_REVIEW_FULL_PREVIEW !== "true") return false;
  const grant = appleReviewWindow(env, now);
  if (
    !grant ||
    !assertIsolatedPublicPreview(env, now) ||
    env.SITE_URL !== env.DOCKED_APPLE_REVIEW_ORIGIN ||
    (!firstPartyApplePreview(env) &&
      env.SITE_URL !== `https://${env.VERCEL_URL}`) ||
    env.REGISTRATION_ENABLED !== "false" ||
    env.DOCKED_COMMERCIAL_CHECKOUT !== "false" ||
    env.DOCKED_ISOLATED_GOOGLE_TEST === "true" ||
    env.DOCKED_ISOLATED_PHONE_TEST === "true" ||
    new URL(env.DOCKED_COMMERCIAL_DATABASE_URL ?? "").username !==
      `docked_isolated_commercial.${previewProject}`
  )
    throw Error("Full Apple review requires the pinned isolated Preview");
  return true;
}

export function appleReviewWindow(env: Env, now = Date.now()) {
  if (env.DOCKED_APPLE_REVIEW_SANDBOX !== "true") return null;
  const start = Date.parse(env.DOCKED_APPLE_REVIEW_START ?? "");
  const until = Date.parse(env.DOCKED_APPLE_REVIEW_UNTIL ?? "");
  const member = env.DOCKED_APPLE_REVIEW_MEMBER ?? "";
  const email = env.DOCKED_APPLE_REVIEW_EMAIL ?? "";
  const origin = env.SITE_URL;
  const purpose = env.DOCKED_APPLE_REVIEW_PURPOSE ?? "attended";
  const maxHours = purpose === "app-review" ? 7 * 24 : 2;
  const live =
    env.VERCEL_ENV === "production" && origin === "https://docked.com.au";
  if (
    (!live && !assertIsolatedPublicPreview(env, now)) ||
    !origin ||
    !Number.isFinite(start) ||
    !Number.isFinite(until) ||
    start > now ||
    until <= now ||
    !["attended", "app-review"].includes(purpose) ||
    until - start > maxHours * 3600000 ||
    !z.string().uuid().safeParse(member).success ||
    !z.string().email().safeParse(email).success
  )
    throw Error("Apple Sandbox review window unavailable");
  const database = new URL(env.DOCKED_APPLE_REVIEW_DATABASE_URL ?? "");
  if (
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    database.search ||
    database.hash ||
    database.pathname !== "/postgres" ||
    database.port !== "5432" ||
    !database.password ||
    decodeURIComponent(database.username) !==
      `docked_apple_review.${previewProject}` ||
    !/^aws-[0-9]+-ap-southeast-2\.pooler\.supabase\.com$/.test(
      database.hostname,
    )
  )
    throw Error("Separate Apple Sandbox database required");
  return {
    start,
    until,
    member,
    email,
    purpose,
    origin,
    deployment: firstPartyApplePreview(env) ? env.VERCEL_DEPLOYMENT_ID! : null,
    database: database.href,
  };
}
