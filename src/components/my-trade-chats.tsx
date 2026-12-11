"use client";
import { useState } from "react";
import { MarketConversations } from "./market-conversations";
import { useMarketCommand } from "./market-listing-dialog";
import { PrivatePurchaseConfirmation, type PurchaseReview } from "./private-purchase-confirmation";

export function MyTradeChats({member, initialRoom, initialFocus}: {
  member: string; initialRoom?: string; initialFocus?: string;
}) {
  const [room, setRoom] = useState(initialRoom);
  const [focus, setFocus] = useState(initialFocus);
  const [review, setReview] = useState<PurchaseReview | null>(null);
  const [notice, setNotice] = useState("");
  const {busy, pending, error, send} = useMarketCommand(member, (result, command, state) => {
    if (command.kind === "review-buy") {
      setReview({...result, availableCredits: state.wallet.spendable} as PurchaseReview);
    } else if (command.kind === "buy" && result.status === "SOLD") {
      setReview(null);
      setNotice("Purchase complete.");
    }
  });
  function closeRoom() {
    setRoom(undefined);
    setFocus(undefined);
    const url = new URL(location.href);
    url.searchParams.delete("offerRoom");
    url.searchParams.delete("focus");
    history.replaceState(history.state,"",url);
  }
  return <>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {pending && !busy && <button className="button" onClick={() => void send(pending.command,true)}>Check original request</button>}
    <MarketConversations key={room ?? "inbox"} member={member}
      initialRoom={room} initialFocus={focus} close={closeRoom}
      openFromInbox={room ? undefined : id => { setNotice(""); setRoom(id); }}
      review={(listing, privateOffer) => { closeRoom(); void send({kind:"review-buy",listing,privateOffer}); }} />
    {review && <PrivatePurchaseConfirmation review={review} disabled={busy || !!pending}
      close={() => setReview(null)} confirm={send} />}
  </>;
}
