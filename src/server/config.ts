import {
  hostedPreviewEnvironmentBound,
  referencesDockedPreviewProject,
} from "@/core/preview-auth";
import { assertDeploymentEnvironment } from "@/core/deployment-environment";
import { reviewOrigin } from "@/core/hosted-review.mjs";
import { betaOrigin } from "@/core/hosted-beta.mjs";
import { assertIsolatedPublicPreview } from "@/core/isolated-public-preview.mjs";
import { customerRequestOrigin } from "@/core/customer-origin";

// Use only the validated site and fixed customer host. Login emails and native
// apps keep their current delivery URL during the two-domain transition.
export function requestSiteUrl(request: Request) {
  return customerRequestOrigin(config().siteUrl, request.headers.get("host"), process.env);
}
export function sameApplicationOrigin(
  origin: string | null,
  env: Record<string, string | undefined> = process.env,
  host: string | null = null,
) {
  if (!origin) return false;
  try {
    const siteUrl = config(env).siteUrl;
    return origin === new URL(customerRequestOrigin(siteUrl, host, env)).origin;
  } catch {
    return false;
  }
}
export function config(env: Record<string, string | undefined> = process.env) {
  assertDeploymentEnvironment(env);
  let isolatedPhoneOrigin: string | undefined;
  if (
    env.DOCKED_ISOLATED_PUBLIC === "true" &&
    env.DOCKED_ISOLATED_PHONE_TEST === "true"
  ) {
    // Only the platform-supplied URL of the fully validated, expiring Preview.
    // Never infer an origin from request Host, forwarded headers or a wildcard.
    assertIsolatedPublicPreview(env);
    isolatedPhoneOrigin = new URL(`https://${env.VERCEL_URL}`).origin;
  }
  if (env.AUTO_PUBLISH_DOCKED_EDGES === "true")
    throw new Error(
      "Automatic Docked publication is not implemented or approved",
    );
  const production = env.APP_ENV === "production";
  if (env.PREVIEW_AUTH_CAPTURE_MODE || env.PREVIEW_AUTH_PROJECT_REF) {
    if (!hostedPreviewEnvironmentBound(env))
      throw new Error(
        "Hosted preview Auth requires the exact reviewed Docked Preview environment binding",
      );
  }
  if (production) {
    if (env.DOCKED_BETA_STAGING !== "true" && !env.SUPABASE_SECRET_KEY)
      throw new Error("Missing SUPABASE_SECRET_KEY");
    if (referencesDockedPreviewProject(env))
      throw new Error("Docked Preview cannot run in production mode");
    if (env.DEMO_MODE === "true" || env.SUPABASE_ENV !== "production")
      throw new Error("Production rejects demo/preview configuration");
    for (const key of [
      "DATABASE_URL",
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SITE_URL",
    ])
      if (
        !env[key] &&
        !(key === "SITE_URL" && env.DOCKED_BETA_STAGING === "true")
      )
        throw new Error(`Missing ${key}`);
    if (
      (!env.SITE_URL?.startsWith("https://") &&
        env.DOCKED_BETA_STAGING !== "true") ||
      (env.LEGAL_ENTITY_VERIFIED !== "true" &&
        env.DOCKED_BETA_STAGING !== "true")
    )
      throw new Error("Production legal/HTTPS gate pending");
  }
  if (
    env.ADS_ENABLED === "true" ||
    env.AFFILIATES_ENABLED === "true" ||
    env.PAID_PLANS_ENABLED === "true" ||
    env.PRO_ENTITLEMENTS_ENABLED === "true" ||
    env.COMPETITIONS_ENABLED === "true" ||
    env.PRIZES_ENABLED === "true" ||
    env.DEALS_ENABLED === "true"
  )
    throw new Error(
      "Monetisation requires a reviewed implementation and fresh opt-in",
    );
  return {
    production,
    reviewOnly: env.DOCKED_HOSTED_REVIEW === "true",
    environment: env.APP_ENV ?? "preview",
    siteUrl:
      isolatedPhoneOrigin ??
      (env.DOCKED_BETA_STAGING === "true"
        ? betaOrigin(env)
        : env.DOCKED_HOSTED_REVIEW === "true"
          ? reviewOrigin(env)
          : (env.SITE_URL ?? "http://localhost:3000")),
    database: !!env.DATABASE_URL,
    auth:
      !!env.NEXT_PUBLIC_SUPABASE_URL &&
      !!env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    registration: env.REGISTRATION_ENABLED === "true",
    publication: false,
    paper: false,
    sending: production && env.SENDING_ENABLED === "true",
  };
}
