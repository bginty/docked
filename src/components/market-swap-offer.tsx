"use client";
import { useState } from "react";
import type { SwapChoice } from "@/core/marketplace";

export function MarketSwapOffer({
  cards,
  fee,
  requested,
  name,
  parent,
  initialCard,
  busy,
  send,
}: {
  cards: SwapChoice[];
  fee: number;
  requested: string;
  name: string;
  parent?: string;
  initialCard?: string;
  busy: boolean;
  send: (input: Record<string, unknown>) => void;
}) {
  const [give, setGive] = useState(
    () => cards.find((c) => c.id === initialCard)?.id ?? "",
  );
  return (
    <details>
      <summary>{parent ? "Make counteroffer" : "Offer a card swap"}</summary>
      <p>
        You receive {name}. {fee ? `You pay ${fee} credits if the other member accepts.` : "This swap is free."}
      </p>
      <label>
        You give{" "}
        <select value={give} onChange={(e) => setGive(e.target.value)}>
          <option value="">Choose your card</option>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.rarity} #{c.serial}
            </option>
          ))}
        </select>
      </label>
      {!cards.length && <p>No eligible unreserved cards available.</p>}
      <button
        className="button"
        disabled={busy || !cards.some((c) => c.id === give)}
        onClick={() =>
          send({
            kind: "offer-swap",
            offered: give,
            requested,
            fee,
            ...(parent ? { parent } : {}),
          })
        }
      >
        {parent ? "Send counteroffer" : "Send swap offer"}
      </button>
    </details>
  );
}
