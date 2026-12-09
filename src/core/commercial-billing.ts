import draft from "../../config/store-credit-package-drafts.json";
import affordable from "../../config/affordable-credit-products.json";
import proposed from "../../config/proposed-google-credit-product.json";
import proposed500 from "../../config/proposed-google-credit-product-500.json";
import apple from "../../config/apple-store-product-drafts.json";
import { commercialPackOffers, paidPackWeights } from "./paid-pack-catalogue";
import { digest } from "./scoring-engine";
export type BillingEnvironment = "commercial" | "acceptance";
export type CommercialProvider = "google" | "apple";
export type CommercialProduct = {
  id: string;
  credits: number;
  audCents: number;
  version: string;
};
export const commercialProducts: CommercialProduct[] = [
  draft,
  affordable,
].flatMap((catalogue) =>
  catalogue.products.map((p) => ({
    id: p.id,
    credits: p.credits,
    audCents: p.priceCents,
    version: catalogue.version,
  })),
);
export const commercialPolicyVersion = "commercial-closed-loop-2026-11-01-v1";
// The operator approves the exact IDs, prices, credits and versions together.
// An edited catalogue needs a new approval. sales_enabled remains the kill switch.
export const standingGoogleCreditSales = "until-revoked:" + digest(commercialProducts);
function candidateProduct(candidate: typeof proposed): CommercialProduct {
  return {
    id: candidate.product.id,
    credits: candidate.product.credits,
    audCents: candidate.product.priceCents,
    version: candidate.version,
  };
}
export const googleProductsWith250 = [...commercialProducts, candidateProduct(proposed)];
export const googleProductsWith500 = [
  ...googleProductsWith250,
  candidateProduct(proposed500),
];
export const googleCreditSalesWith250 = "until-revoked:" + digest(googleProductsWith250);
export const googleCreditSalesWith500 = "until-revoked:" + digest(googleProductsWith500);
const googleCatalogues = new Map<unknown, CommercialProduct[]>([
  [standingGoogleCreditSales, commercialProducts],
  [googleCreditSalesWith250, googleProductsWith250],
  [googleCreditSalesWith500, googleProductsWith500],
]);
/** Expiring approvals and the existing standing approval cover the original catalogue. */
export function approvedGoogleProducts(approval: unknown) {
  return googleCatalogues.get(approval) ?? commercialProducts;
}
export const purchaserMarketTerms = "2026-11-28-seasonal-market-v4";
export const standingMarketplaceTrading = "until-revoked:" + purchaserMarketTerms;
export const commercialAppleProducts: CommercialProduct[] = apple.products.map(
  (p) => ({
    id: p.suggestedId,
    credits: p.credits,
    audCents: Math.round(Number(p.targetPriceAUD) * 100),
    version: "au-apple-credits-2026-11-24-v1",
  }),
);
export const standingAppleCreditSales = "until-revoked:" + digest(commercialAppleProducts);
// The original catalogue retains its standing approval on older deployments.
export const appleProductsWithHighValue: CommercialProduct[] = [
  ...commercialAppleProducts,
  ...[25000, 50000].map((credits) => ({
    id: "au.com.docked.credits" + credits + ".v1",
    credits,
    audCents: credits,
    version: "au-apple-credits-2026-12-10-v1",
  })),
];
export const appleHighValueApproval = "until-revoked:" + digest(appleProductsWithHighValue);
export function approvedAppleProducts(approvals: Record<string, unknown>) {
  return approvals.appleCreditSales === standingAppleCreditSales &&
    approvals.appleAdditionalCreditSales === appleHighValueApproval
    ? appleProductsWithHighValue
    : commercialAppleProducts;
}
export const commercialSports = ["nfl", "afl", "nrl"] as const;
export type CommercialSport = (typeof commercialSports)[number];
export type CommercialReceipt = {
  provider?: CommercialProvider;
  key: string;
  account: string;
  environment: BillingEnvironment;
  product: CommercialProduct;
  state: "PENDING" | "PURCHASED" | "CANCELLED" | "REVOKED" | "REVIEW";
  consumed: boolean;
  reviewReason?: "account-unavailable" | "refund-reversed";
  paid: boolean;
  orderId: string | null;
  grossCents: number | null;
  taxCents: number | null;
  refundedCents: number;
  providerAt: string | null;
};
export function integer(value: unknown): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0)
    throw Error("Invalid accounting integer");
  return n;
}
export function commercialPack(
  sport: CommercialSport,
  family: "STANDARD" | "PREMIUM",
  size: 1 | 3 | 9,
) {
  if (!commercialSports.includes(sport)) throw Error("Sport unavailable");
  const offer = commercialPackOffers.find(
    (p) => p.type === family && p.cards === size,
  );
  if (!offer) throw Error("Pack unavailable");
  const pack = {
    ...offer,
    id: `${sport}:${offer.id}`,
    sport,
    version: offer.id,
    weights: paidPackWeights[family],
    guaranteedSlots: {},
    exhaustion: "FAIL_ENTIRE_PACK",
    duplicatePlayers: "deny",
  };
  return { ...pack, configurationHash: digest(pack) };
}
export function assertCommercialApproval(
  c: {
    environment: BillingEnvironment;
    policy_version: string;
    approvals: Record<string, unknown>;
  },
  environment: BillingEnvironment,
  scope?: "referralPackValidUntil" | "dailyCoreValidUntil" | "paidPackValidUntil" | "ownerPackAwardValidUntil" | "googlePlayCreditSales" | "appleCreditSalesValidUntil" | "marketplaceTrading",
) {
  if (
    c.environment !== environment ||
    c.policy_version !== commercialPolicyVersion
  )
    throw Error("Billing environment or policy mismatch");
  let approvalKey: string = scope && Object.hasOwn(c.approvals, scope) ? scope : "validUntil";
  if (scope === "appleCreditSalesValidUntil" && Object.hasOwn(c.approvals, "appleCreditSales")) {
    approvalKey = "appleCreditSales";
  } else if (environment === "commercial" && (scope === "appleCreditSalesValidUntil" || scope === "ownerPackAwardValidUntil" || scope === "referralPackValidUntil")) {
    approvalKey = scope;
  }
  if (approvalKey === "googlePlayCreditSales") {
    if (!googleCatalogues.has(c.approvals[approvalKey]))
      throw Error("Google Play credit catalogue approval pending");
  } else if (approvalKey === "appleCreditSales") {
    if (c.approvals[approvalKey] !== standingAppleCreditSales)
      throw Error("Apple credit catalogue approval pending");
  } else if (approvalKey === "marketplaceTrading") {
    if (
      c.approvals.marketplaceTrading !== standingMarketplaceTrading ||
      c.approvals.marketplaceTerms !== purchaserMarketTerms
    )
      throw Error("Marketplace trading approval pending");
  } else {
    const value = c.approvals[approvalKey];
    // PostgreSQL's card guard already supports an unbounded timestamptz.
    // Only explicit pack authorisations may use that representation.
    const ongoingPack =
      (approvalKey === "referralPackValidUntil" || approvalKey === "dailyCoreValidUntil" || approvalKey === "paidPackValidUntil" || approvalKey === "ownerPackAwardValidUntil") &&
      value === "infinity";
    const expiry = Date.parse(String(value ?? ""));
    if (!ongoingPack && (!Number.isFinite(expiry) || expiry <= Date.now()))
      throw Error("Commercial approval expired or pending");
  }
  for (const key of [
    "owner",
    "legal",
    "googlePlay",
    "privacy",
    "retention",
    "refundRecovery",
    "playerRights",
    "supplyReconciliation",
  ])
    if (
      typeof c.approvals[key] !== "string" ||
      String(c.approvals[key]).length < 8
    )
      throw Error("Commercial approval pending");
  if (
    c.approvals.withdrawals !== false ||
    c.approvals.prizes !== false ||
    c.approvals.paidEntry !== false ||
    c.approvals.nba !== false
  )
    throw Error("Unsupported commercial launch scope");
}
