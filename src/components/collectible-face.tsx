import {
  collectiblePresentation,
  type JerseyMetadata,
} from "@/core/card-presentation";
import { rarityStyle, rarityPresentation } from "@/core/rarity-theme";
import { PlayerJersey } from "./player-jersey";
import { RarityBadge } from "./rarity-badge";
import { CollectibleFrame } from "./collectible-frame";

export type CollectibleIdentity = JerseyMetadata & {
  name: string;
  position: string;
  eligible_positions?: string[];
  tier: string;
  serial?: number;
  max_supply?: number;
};
export type CollectibleVariant =
  "compact" | "standard" | "detailed" | "reveal" | "lineup";
export function CardPosition({ card }: { card: Pick<CollectibleIdentity, "position" | "eligible_positions"> }) {
  const positions = card.eligible_positions;
  const dual = positions?.length === 2;
  return (
    <span className="collectible-position" data-dual={dual || undefined}>
      {dual ? <>{positions[0]}/<wbr />{positions[1]}</> : card.position || "—"}
    </span>
  );
}
/** The entire collectible. Context actions must be siblings, never children of this face. */
export function CollectibleFace({
  card,
  appliedMultiplier,
  showNumber = true,
  variant = "standard",
}: {
  card: CollectibleIdentity;
  appliedMultiplier?: number;
  showNumber?: boolean;
  variant?: CollectibleVariant;
}) {
  const p = collectiblePresentation(card);
  return (
    <span
      className={`collectible-face collectible-${variant} collectible-material-${rarityPresentation(card.tier).treatment}${p.longName ? " collectible-long-name" : ""}`}
      style={rarityStyle(card.tier)}
      data-card-design="perimeter-v2"
      data-tier={card.tier}
    >
      <span className="collectible-watermark" aria-hidden="true" />
      <CollectibleFrame tier={card.tier} />
      <span className="collectible-top">
        <CardPosition card={card} />
        <RarityBadge
          tier={card.tier}
          appliedMultiplier={appliedMultiplier}
          compact
        />
      </span>
      <span className="collectible-art" aria-hidden="true">
        <PlayerJersey card={card} showNumber={showNumber} />
      </span>
      <span className="collectible-name" data-player-name={p.name}>
        {p.given && <span className="collectible-given">{p.given} </span>}
        <span className="collectible-family" data-fit={p.family.length > 10 ? "compact" : undefined}>{p.family}</span>
      </span>
      <span className="collectible-footer">
        <span className="collectible-city">{p.location}</span>
        <span className="collectible-edition">
          <span className="collectible-serial">{p.serial}</span>
        </span>
      </span>
    </span>
  );
}
