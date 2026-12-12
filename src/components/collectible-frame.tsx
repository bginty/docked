"use client";
import { useId } from "react";
import { rarityPresentation } from "@/core/rarity-theme";

/** Closed, scalable metal rails. Also serialized for the downloadable pack image. */
export function CollectibleFrame({ tier }: { tier: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const finish = rarityPresentation(tier).treatment;
  const pearl = finish === "prism";
  const light = "var(--metal-highlight)";
  const metal = "var(--tier)";
  return (
    <svg className="collectible-frame" viewBox="0 0 340 510" preserveAspectRatio="none"
      aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "-rail"} x1="0%" y1="0%" x2="100%" y2="85%">
          <stop stopColor={pearl ? "#bbc3ff" : metal} />
          <stop offset=".13" stopColor={pearl ? "#fcfbff" : light} />
          <stop offset=".22" stopColor={pearl ? "#b8e9f2" : metal} />
          <stop offset=".4" stopColor={pearl ? "#aa9bbb" : metal} />
          <stop offset=".49" stopColor={pearl ? "#ffe1f6" : light} />
          <stop offset=".59" stopColor={pearl ? "#d1baf0" : metal} />
          <stop offset=".82" stopColor={pearl ? "#b7efeb" : light} />
          <stop offset="1" stopColor={pearl ? "#f6ecff" : metal} />
        </linearGradient>
        <linearGradient id={id + "-sheen"} x1="0%" y1="0%" x2="78%" y2="100%">
          <stop stopColor="#031123" stopOpacity=".65" />
          <stop offset=".14" stopColor="#fff" stopOpacity=".84" />
          <stop offset=".23" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#051023" stopOpacity=".4" />
          <stop offset=".74" stopColor="#fff" stopOpacity=".75" />
          <stop offset=".84" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#050e1a" stopOpacity=".44" />
        </linearGradient>
        {finish === "matte" && (
          <pattern id={id + "-brush"} width="2" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(-20)">
            <path d="M0 .5H2" stroke="#fff" strokeOpacity=".24" strokeWidth=".6" />
          </pattern>
        )}
      </defs>
      <g fill="none">
        <rect x="2" y="2" width="336" height="506" rx="22" stroke="#263549" strokeWidth="4" />
        <rect x="8" y="8" width="324" height="494" rx="17" stroke={"url(#" + id + "-rail)"} strokeWidth="9" />
        <rect x="6" y="6" width="328" height="498" rx="19" stroke={"url(#" + id + "-sheen)"} strokeWidth="3" />
        {finish === "matte" && (
          <rect x="8" y="8" width="324" height="494" rx="17" stroke={"url(#" + id + "-brush)"} strokeWidth="8" />
        )}
        <rect x="9" y="9" width="322" height="492" rx="16" stroke={finish === "matte" ? "#eff8ff" : light} strokeWidth="1.6" strokeOpacity=".88" />
        <rect x="12" y="12" width="316" height="486" rx="14" stroke={"url(#" + id + "-sheen)"} strokeWidth="2.5" />
        <rect x="15" y="15" width="310" height="480" rx="12" stroke={metal}
          strokeWidth={finish === "matte" || finish === "solid" ? 1 : 2} strokeOpacity=".75" />
        {(finish === "double" || finish === "foil" || pearl) && (
          <rect x="18.5" y="18.5" width="303" height="473" rx="10" stroke={"url(#" + id + "-rail)"} strokeWidth="1" strokeOpacity=".62" />
        )}
      </g>
    </svg>
  );
}
