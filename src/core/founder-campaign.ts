// A bounded category only. No campaign names, free text, referrers or click IDs.
export function signupChannel(params: URLSearchParams) {
  const source = params.get("utm_source")?.trim().toLowerCase();
  const medium = params.get("utm_medium")?.trim().toLowerCase();
  if (medium === "influencer") return "Influencer";
  if (medium === "partnership") return "Sporting partner";
  if (medium === "organic") return "Organic";
  if (medium === "direct" && source === "direct") return "Direct";
  if (!source || !medium) return "Unknown";
  if (
    ["cpc", "ppc", "paid", "paid_social", "paid_search", "display"].includes(
      medium,
    )
  ) {
    if (source === "google") return "Google Ads";
    if (["facebook", "instagram", "meta"].includes(source)) return "Meta Ads";
    if (source === "tiktok") return "TikTok Ads";
  }
  return "Other";
}
