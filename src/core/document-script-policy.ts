import { randomBytes } from "node:crypto";
import { localMarketplaceAcceptance } from "./local-marketplace-acceptance.mjs";

export function documentScriptPolicy() {
  const nonce = randomBytes(18).toString("base64");
  const developmentEval = localMarketplaceAcceptance() ? " 'unsafe-eval'" : "";
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${developmentEval}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
  return { nonce, policy };
}
