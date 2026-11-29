import type { Sql } from "postgres";
import { z } from "zod";
import {
  SignedDataVerifier,
  Environment,
} from "@apple/app-store-server-library";
import { X509Certificate } from "node:crypto";
import trust from "../../config/apple-store-trust.json";
import config from "../../config/mobile-store-release.json";
import { applePreviewReceipt } from "./apple-commercial-verifier";
import type { AppleTransactionReader } from "./apple-store-verification";
import type { CommercialLedger } from "./commercial-ledger";
import type { CommercialReceipt } from "../core/commercial-billing";
import { firstPartyApplePreview } from "../core/isolated-public-preview.mjs";

export async function assertApplePreviewInventory(sql: Sql) {
  const [row] = await sql`select c.environment, c.transfers_enabled,
    exists(select 1 from commercial_billing.definitions d where d.approved) as available,
    not exists(select 1 from commercial_billing.definitions d where d.approved and (
      not (d.snapshot @> '{"synthetic":true,"testInventory":true}'::jsonb) or d.rights_reference is distinct from 'isolated-v30-synthetic-fixture')) as fictional
    from commercial_billing.control c where id`;
  if (
    row?.environment !== "acceptance" ||
    row.transfers_enabled !==
      (firstPartyApplePreview(process.env) &&
        process.env.DOCKED_COMMERCIAL_MARKETPLACE === "true") ||
    !row.available ||
    !row.fictional
  )
    throw Error("Isolated fictional pack inventory required");
}

export function fullPreviewAppleWallet(
  deps: {
    member: string;
    account: string;
    ledger: CommercialLedger;
    reader: AppleTransactionReader;
    withGrant: <T>(job: () => Promise<T>) => Promise<T>;
    rate: () => Promise<boolean>;
  },
  signatures: Pick<
    SignedDataVerifier,
    "verifyAndDecodeTransaction"
  > = new SignedDataVerifier(
    [new X509Certificate(trust.certificate).raw],
    true,
    Environment.SANDBOX,
    config.appleBundleId,
  ),
) {
  if (deps.ledger.environment !== "acceptance")
    throw Error("Isolated Apple wallet required");
  const decode = async (jws: string) => {
    if (!jws || jws.length > 16000) throw Error("Invalid Sandbox transaction");
    return applePreviewReceipt(
      await signatures.verifyAndDecodeTransaction(jws),
      deps.account,
    );
  };
  return {
    session: () =>
      deps.withGrant(async () => {
        if (!(await deps.rate()))
          throw Error("Please wait before another request");
        const products = await deps.ledger.checkout(
          deps.member,
          assertApplePreviewInventory,
          "apple",
        );
        return {
          member: deps.member,
          accountBinding: deps.account,
          environment: "test" as const,
          products,
          sandboxBalance: (await deps.ledger.wallet(deps.member)).spendable,
        };
      }),
    receipt: async (body: unknown) => {
      const { token } = z
        .object({ token: z.string().min(1).max(16000) })
        .strict()
        .parse(body);
      await deps.withGrant(async () => {
        if (!(await deps.rate()))
          throw Error("Please wait before another request");
      });
      const original = await decode(token);
      const latest = await deps.reader.getTransactionInfo(original.orderId!);
      const current: CommercialReceipt = await decode(
        latest.signedTransactionInfo ?? "",
      );
      if (
        current.orderId !== original.orderId ||
        current.product.id !== original.product.id ||
        current.grossCents !== original.grossCents ||
        Date.parse(current.providerAt!) < Date.parse(original.providerAt!)
      )
        throw Error("Sandbox transaction readback mismatch");
      return deps.withGrant(async () => {
        const outcome = await deps.ledger.accept(
          current,
          deps.member,
          current.orderId!,
          assertApplePreviewInventory,
        );
        if (outcome.state !== "PURCHASED" && outcome.state !== "REVOKED")
          throw Error("Sandbox transaction requires review");
        return {
          state: outcome.state as "PURCHASED" | "REVOKED",
          receipt: current.orderId!,
          reconciliationRequired: false,
        };
      });
    },
  };
}
