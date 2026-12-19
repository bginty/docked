"use client";

import { rarityRule } from "@/core/card-rarity";
import type { AwardedCard } from "@/core/pack-opening";
import { rarityStyle } from "@/core/rarity-theme";
import { PackPullShare } from "./pack-pull-share";
import { FantasyCardArtwork } from "./fantasy-card-artwork";

/** One receipt-backed presentation for every pull; never performs fulfilment. */
export function PackReviewCard({
  card,
  owned,
  shareOwner,
  bestPull = false,
  featured = false,
  onView,
}: {
  card: AwardedCard;
  owned: boolean;
  shareOwner?: string;
  bestPull?: boolean;
  featured?: boolean;
  onView: (card: AwardedCard) => void;
}) {
  return (
    <li
      className={`pack-review-card${bestPull ? " pack-best-pull" : ""}`}
      style={rarityStyle(card.tier)}
      data-featured={featured || undefined}
    >
      {featured ? (
        <div className="pack-review-art" aria-hidden="true">
          <FantasyCardArtwork card={card} faceOnly />
        </div>
      ) : <div className="pack-review-badge">
        <span className={`pack-position tier-${card.tier.toLowerCase()}`}>
          {card.position}
        </span>
        {bestPull && <span className="pack-best-label">Best pull</span>}
      </div>}
      <div className="pack-review-details">
        {featured && <span className="pack-best-label">Best pull · {card.position}</span>}
        <div className="pack-review-name">
          <strong title={card.name}>{card.name}</strong>
        </div>
        <span className="pack-review-team" title={card.team}>
          {card.team}
        </span>
        <div className="pack-review-metadata">
          <span>{rarityRule(card.tier).label}</span>
          <span>{card.tier === "CORE" ? "Unlimited" : `#${card.serial}`}</span>
        </div>
      </div>
      <div className="pack-summary-card-actions">
        <PackPullShare card={card} owned={owned} shareOwner={shareOwner} />
        <button
          type="button"
          className="pack-control secondary pack-review-view"
          aria-label={`View ${card.name}`}
          onClick={() => onView(card)}
        >
          View
        </button>
      </div>
    </li>
  );
}
