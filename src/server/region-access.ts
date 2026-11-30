import "server-only";
import { config } from "./config";
import { db } from "./db";
import { identity } from "./auth";
import { previewCommunityPolicy } from "./preview-community";
import { eligible, type RegionPolicy } from "@/core/policy";
export async function regionAccess(feature: string, operator?: string) {
  if (!["community_social", "public_profiles"].includes(feature))
    return { allowed: false, policy: null };
  if (!config().database || !config().auth)
    return { allowed: false, policy: null };
  const who = await identity();
  if (!who) return { allowed: false, policy: null };
  const sql = db();
  const rows =
    await sql`select r.id,r.country,r.state,r.effective_from,r.approved,r.minimum_age,r.features,r.operators,
      r.evidence,r.version,to_jsonb(r.effective_to) as ends,to_jsonb(r.review_at) as review_due
      from private.region_policies r where not r.preview_community_only
      and r.country=${who.profile.country} and r.state=${who.profile.state}
      and r.effective_from<=now() and r.effective_to>now() order by r.effective_from desc,r.id desc limit 1`;
  if (!rows[0]) return previewCommunityPolicy(who, feature, operator);
  const r = rows[0];
  const p: RegionPolicy = {
    country: r.country,
    state: r.state,
    effectiveFrom: r.effective_from.toISOString(),
    effectiveTo: r.ends,
    reviewAt: r.review_due,
    approved: r.approved,
    minimumAge: r.minimum_age,
    features: r.features,
    operators: r.operators,
    evidence: r.evidence,
    version: r.version,
  };
  const regular = {
    allowed: eligible(
      p,
      {
        country: who.profile.country,
        state: who.profile.state,
        ageAttested: who.profile.age_attested,
      },
      feature,
      new Date().toISOString(),
      operator,
    ),
    policy: r.id as string,
  };
  return regular.allowed
    ? regular
    : previewCommunityPolicy(who, feature, operator);
}
