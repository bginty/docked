"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isCustomerSport, sportDisplayName } from "@/core/customer-sports";
import { packShopHref } from "@/core/pack-presentation";
import { PackArtwork } from "./pack-artwork";

// Normally issued during account setup. The shop only mounts this fallback
// for a verified member with an outstanding starter entitlement.
export function CoreStarter({
  member,
  sport,
  onClaimed,
}: {
  member: string;
  sport: string;
  onClaimed?: () => Promise<unknown>;
}) {
  const attempted = useRef(false);
  const [error, setError] = useState(false);
  const [issued, setIssued] = useState<{ sport: string; allSports: boolean }>();

  const recover = useCallback(async () => {
    setError(false);
    try {
      const response = await fetch("/api/rewards/core?sport=" + sport, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "starter",
          sport,
          expectedMember: member,
        }),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (result.member !== member || !isCustomerSport(result.sport))
        throw Error();
      setIssued({ sport: result.sport, allSports: result.allSports === true });
      void onClaimed?.().catch(() => undefined);
    } catch {
      setError(true);
    }
  }, [member, sport, onClaimed]);

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    void recover();
  }, [recover]);

  return (
    <section className="core-starter" aria-label="Core starter packs">
      <div className="core-starter-heading">
        <div>
          <h3>Core starter packs</h3>
          <p role="status">
            {error
              ? "We couldn’t confirm your packs. Check My Packs or try again."
              : issued?.allSports
                ? "15 free packs are in My Packs. Open 5 in each sport."
                : issued
                  ? `Check My Packs for your ${sportDisplayName(issued.sport)} starter packs.`
                  : "Getting 5 free Core 9-card packs for each sport…"}
          </p>
        </div>
        <div aria-hidden="true">
          <PackArtwork
            name="Core starter"
            sport={issued?.sport ?? sport}
            count={9}
            core
            compact
          />
        </div>
      </div>
      {error && (
        <button type="button" className="pack-control" onClick={recover}>
          Try again
        </button>
      )}
      {(issued || error) && (
        <a
          className="pack-control primary"
          href={packShopHref(issued?.sport ?? sport, "mine")}
        >
          Open My Packs
        </a>
      )}
    </section>
  );
}
