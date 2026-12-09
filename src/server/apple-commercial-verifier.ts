import {
  Environment,
  type SignedDataVerifier,
  type JWSTransactionDecodedPayload,
} from "@apple/app-store-server-library";
import {
  appleProductsWithHighValue,
  type CommercialReceipt,
} from "../core/commercial-billing";
import config from "../../config/mobile-store-release.json";
import { commercialReceiptKey } from "./commercial-ledger";
import type { AppleTransactionReader } from "./apple-store-verification";

const appleId = /^\d{1,32}$/;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
type Decoder = Pick<
  SignedDataVerifier,
  "verifyAndDecodeTransaction" | "verifyAndDecodeNotification"
>;

function timestamp(value: number | undefined): value is number {
  return (
    !!value &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= Date.now() + 300_000
  );
}

// Input to this normalizer must already have passed Apple's JWS verifier.
export function appleCommercialReceipt(
  t: JWSTransactionDecodedPayload,
  account: string,
): CommercialReceipt {
  return appleReceiptForEnvironment(t, account, "commercial");
}

/** QA only. The isolated ledger also independently rejects the other environment. */
export function applePreviewReceipt(t: JWSTransactionDecodedPayload, account: string): CommercialReceipt {
  return appleReceiptForEnvironment(t, account, "acceptance");
}

function appleReceiptForEnvironment(t: JWSTransactionDecodedPayload, account: string, environment: CommercialReceipt["environment"]): CommercialReceipt {
  const product = appleProductsWithHighValue.find((p) => p.id === t.productId);
  if (
    !product ||
    t.bundleId !== config.appleBundleId ||
    t.environment !== (environment === "commercial" ? Environment.PRODUCTION : Environment.SANDBOX) ||
    t.storefront !== "AUS" ||
    t.currency !== "AUD" ||
    t.type !== "Consumable" ||
    t.quantity !== 1 ||
    t.inAppOwnershipType !== "PURCHASED" ||
    !uuid.test(account) ||
    t.appAccountToken?.toLowerCase() !== account.toLowerCase() ||
    !appleId.test(t.transactionId ?? "") ||
    !timestamp(t.signedDate) ||
    !timestamp(t.purchaseDate) ||
    t.purchaseDate > t.signedDate ||
    !Number.isSafeInteger(t.price) ||
    t.price! <= 0 ||
    t.price! % 10 !== 0
  ) {
    throw Error("Apple purchase evidence rejected");
  }
  const gross = t.price! / 10;
  let state: CommercialReceipt["state"] =
    gross === product.audCents ? "PURCHASED" : "REVIEW";
  let refunded = 0;
  if (
    t.revocationDate !== undefined ||
    t.revocationType !== undefined ||
    t.revocationPercentage !== undefined ||
    t.revocationReason !== undefined
  ) {
    state = "REVIEW";
    if (
      timestamp(t.revocationDate) &&
      t.revocationDate >= t.purchaseDate &&
      t.revocationDate <= t.signedDate
    ) {
      if (
        t.revocationType === "REFUND_FULL" &&
        (t.revocationPercentage === undefined ||
          t.revocationPercentage === 100000)
      ) {
        state = "REVOKED";
        refunded = gross;
      } else if (
        t.revocationType === "REFUND_PRORATED" &&
        Number.isInteger(t.revocationPercentage) &&
        t.revocationPercentage! > 0 &&
        t.revocationPercentage! < 100000
      ) {
        // A rounded percentage alone may not establish an exact cent amount. Hold for reconciliation.
        const scaled = BigInt(gross) * BigInt(t.revocationPercentage!);
        if (scaled % 100000n === 0n) refunded = Number(scaled / 100000n);
      }
    }
  }
  return {
    provider: "apple",
    environment,
    key: commercialReceiptKey("apple", t.transactionId!),
    product,
    account: account.toLowerCase(),
    state,
    grossCents: gross,
    taxCents: null,
    refundedCents: refunded,
    providerAt: new Date(t.signedDate).toISOString(),
    orderId: t.transactionId!,
    paid: true,
    consumed: false,
  };
}

export class AppleCommercialVerifier {
  constructor(
    private decoder: Decoder,
    private reader: AppleTransactionReader,
    private appId: number,
  ) {}
  private async decode(jws: string, account: string) {
    if (!jws || jws.length > 16000) throw Error("Invalid Apple transaction");
    return appleCommercialReceipt(
      await this.decoder.verifyAndDecodeTransaction(jws),
      account,
    );
  }
  async refresh(id: string, account: string) {
    if (!appleId.test(id) || !uuid.test(account))
      throw Error("Invalid Apple transaction reference");
    const current = await this.reader.getTransactionInfo(id);
    const receipt = await this.decode(
      current.signedTransactionInfo ?? "",
      account,
    );
    if (receipt.orderId !== id)
      throw Error("Apple transaction reference mismatch");
    return receipt;
  }
  async verify(jws: string, account: string) {
    const original = await this.decode(jws, account);
    const latest = await this.refresh(original.orderId!, account);
    if (
      latest.product.id !== original.product.id ||
      latest.grossCents !== original.grossCents ||
      Date.parse(latest.providerAt!) < Date.parse(original.providerAt!)
    )
      throw Error("Apple transaction readback mismatch");
    return latest;
  }
  async notification(signed: string) {
    if (!signed || signed.length > 64000) throw Error("Invalid notification");
    const n = await this.decoder.verifyAndDecodeNotification(signed);
    if (
      n.version !== "2.0" ||
      !uuid.test(n.notificationUUID ?? "") ||
      !timestamp(n.signedDate) ||
      n.data?.bundleId !== config.appleBundleId ||
      n.data.environment !== Environment.PRODUCTION ||
      n.data.appAppleId !== this.appId ||
      !/^[A-Z_]{1,64}$/.test(n.notificationType ?? "")
    ) {
      throw Error("Invalid Apple notification");
    }
    const notice = {
      id: n.notificationUUID!.toLowerCase(),
      type: n.notificationType!,
      signedAt: n.signedDate,
    };
    if (notice.type === "TEST") return { ...notice, transactionId: null };
    const jws = n.data.signedTransactionInfo;
    if (!jws || jws.length > 16000)
      throw Error("Missing signed Apple transaction");
    const t = await this.decoder.verifyAndDecodeTransaction(jws);
    const r = appleCommercialReceipt(t, t.appAccountToken ?? "");
    return { ...notice, transactionId: r.orderId };
  }
}
