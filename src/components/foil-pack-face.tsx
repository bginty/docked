import { productNameplate } from "../brand/customer-brand";
import { sportDisplayName } from "../core/customer-sports";
import type { finishedFoilPack } from "../core/foil-pack-artwork";

type FaceProps = {
  asset: NonNullable<ReturnType<typeof finishedFoilPack>>;
  sizes: string;
  decorative?: boolean;
  loading?: "lazy" | "eager";
};

export function FoilPackFace({ asset, sizes, decorative, loading }: FaceProps) {
  const sportName = sportDisplayName(asset.sport);
  return (
    <span className="foil-pack-face" data-tier={asset.tier}>
      <img src={asset.src} srcSet={asset.srcSet} sizes={sizes}
        width={240} height={360} alt={decorative ? "" : asset.label}
        loading={loading} decoding="async" draggable={false} />
      {productNameplate && <span className="foil-preview-nameplate" aria-hidden="true" style={{ backgroundImage: `url("${productNameplate}")` }} />}
      <span className="foil-sport-name" aria-hidden="true">
        {asset.sport === "nfl" ? <span className="foil-printed-name">{sportName}</span> : sportName}
      </span>
      {asset.tier === "CORE" && <span className="foil-core-count" aria-hidden="true">{asset.count} cards</span>}
    </span>
  );
}
