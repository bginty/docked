"use client";
import { creditName } from "../brand/customer-brand";
import { FantasySheet } from "./fantasy-sheet";

export type PurchaseReview = {
  review: string; listing: string; price: number; fee: number; net: number; policy: string;
  expires: number; privateOffer?: string; availableCredits?: number;
  cardSnapshot?: { name: string; serial: number };
};

export function PrivatePurchaseConfirmation({ review, disabled, close, confirm }: {
  review: PurchaseReview; disabled: boolean; close: () => void;
  confirm: (command: Record<string, unknown>) => void;
}) {
  return <FantasySheet title="Confirm private purchase" onClose={close}>
    <h3>{review.cardSnapshot?.name} · Copy #{review.cardSnapshot?.serial}</h3>
    <p>You pay {review.price.toLocaleString()} {creditName}.</p>
    <p>Available at review: {review.availableCredits?.toLocaleString()} credits</p>
    <button type="button" className="button primary"
      disabled={disabled || (review.availableCredits ?? 0) < review.price}
      onClick={() => confirm({kind:"buy", listing:review.listing, review:review.review,
        privateOffer:review.privateOffer, expectedPrice:review.price, policy:review.policy, confirmed:true})}>
      Confirm purchase
    </button>
  </FantasySheet>;
}
