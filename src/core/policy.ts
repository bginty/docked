export type RegionPolicy = {
  country: string;
  state: string;
  effectiveFrom: string;
  effectiveTo: string;
  reviewAt: string;
  approved: boolean;
  minimumAge: number;
  features: string[];
  operators: string[];
  evidence: string;
  version: string;
};
export function eligible(
  policy: RegionPolicy | null,
  location: { country: string; state: string; ageAttested: boolean },
  feature: string,
  now: string,
  operator?: string,
) {
  if (
    !policy ||
    !policy.approved ||
    !policy.evidence ||
    policy.country !== location.country ||
    policy.state !== location.state ||
    !location.ageAttested
  )
    return false;
  const t = Date.parse(now);
  const effectiveTo = policy.effectiveTo === "infinity" ? Infinity : Date.parse(policy.effectiveTo);
  const reviewAt = policy.reviewAt === "infinity" ? Infinity : Date.parse(policy.reviewAt);
  return (
    t >= Date.parse(policy.effectiveFrom) &&
    t < effectiveTo &&
    t < reviewAt &&
    policy.features.includes(feature) &&
    (!operator || policy.operators.includes(operator))
  );
}
