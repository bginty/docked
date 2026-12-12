"use client";

import { useState } from "react";
import { friendPackVersion } from "@/core/referral-rewards";
import type { PublicSport } from "@/core/public-customer";

export function FriendInvite({ code, sport }: { code: string; sport: PublicSport }) {
  const [status, setStatus] = useState("");
  async function copy(link: boolean) {
    const url = new URL("/app/signup", window.location.origin);
    url.search = new URLSearchParams({ ref: code, campaign: friendPackVersion, sport }).toString();
    try {
      await navigator.clipboard.writeText(link ? url.href : code);
      setStatus(link ? "Invite link copied." : "Code copied.");
    } catch {
      setStatus("Select and copy your code above.");
    }
  }
  return <>
    <p>Your referral code<br /><strong>{code}</strong></p>
    <div className="actions">
      <button type="button" className="pack-control primary" onClick={() => copy(true)}>Copy invite link</button>
      <button type="button" className="pack-control secondary" onClick={() => copy(false)}>Copy code</button>
    </div>
    <p role="status">{status}</p>
  </>;
}
