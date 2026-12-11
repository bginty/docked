import type { aflJersey } from "@/core/afl-jerseys";

const front = "M62 9Q90 18 118 9L143 20Q138 48 149 68C142 91 141 129 146 161Q90 170 34 161C39 129 38 91 31 68Q42 48 37 20Z";
const armholes = "M37 19Q43 49 31 69M143 19Q137 49 149 69";
const collar = "M62 10Q65 18 90 34Q115 18 118 10";

export function AflGuernsey({ id, design, number, className }: {
  id: string;
  design: NonNullable<ReturnType<typeof aflJersey>>;
  number?: string;
  className: string;
}) {
  const lightInk = design.ink === "light";
  return (
    <svg className={`player-jersey ${className}`} viewBox="0 0 180 176" aria-hidden="true" focusable="false"
      data-uniform="guernsey" data-team-key={design.key} data-afl-template={design.key}
      data-number-source={number === undefined ? "unavailable" : "verified-metadata"}>
      <defs>
        <clipPath id={`${id}-cut`}><path d={front} /></clipPath>
        <linearGradient id={`${id}-cloth`}>
          <stop stopColor="#060810" stopOpacity=".4" />
          <stop offset=".09" stopColor="#fff" stopOpacity=".09" />
          <stop offset=".19" stopColor="#050612" stopOpacity=".08" />
          <stop offset=".38" stopColor="#fff" stopOpacity=".07" />
          <stop offset=".62" stopColor="#fff" stopOpacity="0" />
          <stop offset=".84" stopColor="#050612" stopOpacity=".13" />
          <stop offset=".93" stopColor="#fff" stopOpacity=".11" />
          <stop offset="1" stopColor="#060810" stopOpacity=".44" />
        </linearGradient>
        <radialGradient id={`${id}-light`} cx=".28" cy="0" r="1.12">
          <stop stopColor="#edf4ff" stopOpacity=".24" />
          <stop offset=".36" stopColor="#edf4ff" stopOpacity=".035" />
          <stop offset=".68" stopColor="#050916" stopOpacity="0" />
          <stop offset="1" stopColor="#050916" stopOpacity=".23" />
        </radialGradient>
        <linearGradient id={`${id}-fold`}>
          <stop stopColor="#000" stopOpacity="0" />
          <stop offset=".45" stopColor="#04060c" stopOpacity=".32" />
          <stop offset=".62" stopColor="#fff" stopOpacity=".14" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-edge`} x2="0" y2="1">
          <stop stopColor="#fff" stopOpacity=".50" />
          <stop offset=".36" stopColor="#ccd8eb" stopOpacity=".18" />
          <stop offset="1" stopColor="#070910" stopOpacity=".55" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}-cut)`}>
        <path d={front} fill={design.body} />
        {design.panels.map(panel => <path key={panel.d} d={panel.d} fill={panel.fill} />)}
        <path d={front} fill={`url(#${id}-cloth)`} />
        <path d={front} fill={`url(#${id}-light)`} />
        <g fill={`url(#${id}-fold)`} opacity=".55">
          <path d="M33 69Q54 96 55 138Q50 115 34 88ZM40 159Q53 140 53 117Q57 142 53 165Z" />
          <path d="M147 69Q125 100 123 133Q130 109 147 88ZM142 118Q129 140 113 164H124Q139 146 142 118Z" />
        </g>
        <path d="M36 76Q44 108 38 155M144 76Q136 107 142 155"
          fill="none" stroke="#eef1f4" strokeOpacity=".12" strokeWidth=".85" />
        <path d="M32 155Q90 165 148 155V160Q90 170 32 160Z" fill="#060912" opacity=".28" />
        <path d="M33 157Q90 167 147 157" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth=".8" strokeDasharray="1.2 1.3" />
        <path d={armholes} fill="none" stroke="#0b0e18" strokeOpacity=".48" strokeWidth="9" />
        <path d={armholes} fill="none" stroke={design.armhole ?? design.collar} strokeWidth="6" />
        <path d="M62 8Q90 18 118 8Q115 19 90 34Q65 19 62 8Z" fill="#090d16" />
        <path d="M63 10Q90 17 117 10" fill="none" stroke={design.collar} strokeWidth="3" />
        <path d={collar} fill="none" stroke="#080d15" strokeOpacity=".45" strokeWidth="8" />
        <path d={collar} fill="none" stroke={design.collar} strokeWidth="5.5" />
        <path d="M60 12Q64 22 90 38Q116 22 120 12" fill="none" stroke="#fff" strokeOpacity=".23" strokeWidth=".75" />
      </g>
      <path d={front} fill="none" stroke={`url(#${id}-edge)`} strokeWidth="1.2" />
      {number !== undefined && (
        <text className="jersey-number" x="90" y="91" textAnchor="middle"
          fill={lightInk ? "#fffaf0" : "#172033"} stroke={lightInk ? "#111728" : "#fffaf0"}
          strokeWidth="2.6" strokeLinejoin="round" paintOrder="stroke" fontSize="31"
          fontFamily="Impact, 'Arial Black', Arial, sans-serif" fontWeight="900" letterSpacing="-1">
          {number}
        </text>
      )}
    </svg>
  );
}
