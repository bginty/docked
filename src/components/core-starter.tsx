"use client";

import { useState } from "react";
import {
  customerSports,
  isCustomerSport,
  sportDisplayName,
} from "@/core/customer-sports";
import { packShopHref } from "@/core/pack-presentation";
import { PackArtwork } from "./pack-artwork";

export function CoreStarter({
  member,
  sport,
}: {
  member: string;
  sport: string;
}) {
  const [choice, setChoice] = useState(sport);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState("");

  async function claim() {
    if (busy || issued || !isCustomerSport(choice)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/rewards/core?sport=" + choice, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "starter",
          sport: choice,
          expectedMember: member,
        }),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (result.member !== member || !isCustomerSport(result.sport))
        throw Error();
      setIssued(result.sport);
    } catch {
      setError(
        "We couldn’t confirm your starter packs. Check My Packs or try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="core-starter" aria-label="Core starter packs">
      <div className="core-starter-heading">
        <div>
          <h3>Core starter packs</h3>
          <p role="status">
            {issued
              ? `Your three ${sportDisplayName(issued)} packs are in My Packs.`
              : "Choose one sport for 3 free packs of 9 Core cards. One choice per account."}
          </p>
        </div>
        <div aria-hidden="true">
          <PackArtwork
            name="Core starter"
            sport={issued || choice}
            count={9}
            core
            compact
          />
        </div>
      </div>
      {issued ? (
        <a className="pack-control primary" href={packShopHref(issued, "mine")}>
          Open My Packs
        </a>
      ) : (
        <>
          <select
            aria-label="Starter sport"
            value={choice}
            disabled={busy}
            onChange={(e) => setChoice(e.target.value)}
          >
            {customerSports.map((s) => (
              <option key={s} value={s}>
                {sportDisplayName(s)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="pack-control primary"
            disabled={busy}
            onClick={claim}
          >
            {busy ? "Getting packs…" : "Get 3 free packs"}
          </button>
          {error && (
            <p role="alert">
              {error} <a href={packShopHref(choice, "mine")}>My Packs</a>
            </p>
          )}
        </>
      )}
    </section>
  );
}
