import "server-only";
import { X509Certificate } from "node:crypto";
import {
  AppStoreServerAPIClient,
  Environment,
  SignedDataVerifier,
} from "@apple/app-store-server-library";
import trust from "../../config/apple-store-trust.json";
import config from "../../config/mobile-store-release.json";
import {
  commercialMemberActive,
  commercialRuntime,
} from "./commercial-runtime";
import { AppleCommercialVerifier } from "./apple-commercial-verifier";

export function appleProductionVerifier() {
  if (
    process.env.VERCEL_ENV !== "production" ||
    process.env.DOCKED_BETA_STAGING === "true" ||
    process.env.DOCKED_APPLE_COMMERCIAL_SERVICE !== "true" ||
    process.env.DOCKED_COMMERCIAL_SERVICE !== "true"
  )
    throw Error("Apple commercial service unavailable");
  const appId = Number(process.env.DOCKED_APPLE_APP_ID);
  const issuer = process.env.DOCKED_APPLE_ISSUER_ID ?? "";
  const keyId = process.env.DOCKED_APPLE_IAP_KEY_ID ?? "";
  const privateKey = process.env.DOCKED_APPLE_IAP_PRIVATE_KEY;
  if (
    !Number.isSafeInteger(appId) ||
    appId <= 0 ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(issuer) ||
    !/^[A-Z0-9]{10}$/.test(keyId) ||
    !privateKey
  )
    throw Error("Apple server configuration unavailable");
  const root = new X509Certificate(trust.certificate);
  const decoder = new SignedDataVerifier(
    [root.raw],
    true,
    Environment.PRODUCTION,
    config.appleBundleId,
    appId,
  );
  const reader = new AppStoreServerAPIClient(
    privateKey.replace(/\\n/g, "\n"),
    keyId,
    issuer,
    config.appleBundleId,
    Environment.PRODUCTION,
  );
  return new AppleCommercialVerifier(decoder, reader, appId);
}

export async function appleCommercialRuntime() {
  const verifier = appleProductionVerifier();
  const { ledger } = await commercialRuntime();
  if (ledger.environment !== "commercial")
    throw Error("Apple ledger environment mismatch");
  return { ledger, verifier, memberActive: commercialMemberActive };
}
