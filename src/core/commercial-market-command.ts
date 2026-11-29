import { z } from "zod";
const id = z.string().uuid();
const price = z.number().int().min(1).max(1_000_000_000);
const revision = z.number().int().min(1);
/** Fixed-price commercial commands only. No swaps, cash-out or client amounts
 * other than the seller's asking price and the buyer's reviewed-price check. */
export const commercialMarketCommand = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("list-core-swap"), card: id }),
  z.strictObject({ kind: z.literal("list-for-swaps"), card: id }),
  z
    .object({
      kind: z.literal("list"),
      card: id,
      price,
      policy: z.string().max(100).optional(),
      preference: z.literal("sell"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("reprice-listing"),
      listing: id,
      price,
      policy: z.string().max(100).optional(),
      expectedRevision: revision,
    })
    .strict(),
  z
    .object({
      kind: z.literal("cancel-listing"),
      listing: id,
      expectedRevision: revision.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("review-buy"), listing: id, privateOffer: id.optional() }).strict(),
  z
    .object({
      kind: z.literal("buy"),
      listing: id,
      review: id,
      privateOffer: id.optional(),
      expectedPrice: price,
      policy: z.string().max(100),
      confirmed: z.literal(true),
    })
    .strict(),
]);
export const commercialMarketEnvelope = z
  .object({ request: id, command: commercialMarketCommand })
  .strict();
export const swapEnvelope = z.strictObject({
  request: id,
  command: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("offer-swap"),
      offered: id,
      requested: id,
      parent: id.optional(),
      fee: z.union([z.literal(0), z.literal(50)]),
    }),
    z.strictObject({
      kind: z.literal("accept-swap"),
      offer: id,
      fee: z.union([z.literal(0), z.literal(50)]),
    }),
    z.strictObject({ kind: z.literal("cancel-swap"), offer: id }),
    z.strictObject({ kind: z.literal("decline-swap"), offer: id }),
  ]),
});
export type SwapEnvelope = z.infer<typeof swapEnvelope>;
export type CommercialMarketEnvelope = z.infer<typeof commercialMarketEnvelope>;
