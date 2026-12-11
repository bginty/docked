import { teamColours } from "./sport-team-colours";

const navy = "#09162d";
const royal = "#063ba8";
const black = "#111113";
const white = "#f6f5f2";
const red = "#e40c26";
const gold = "#ffca19";

type Panel = { fill: string; d: string };
type Guernsey = {
  body: string;
  collar: string;
  armhole?: string;
  ink: "light" | "dark";
  panels: readonly Panel[];
};

// Coordinates follow the front of the shared 180 × 176 guernsey silhouette.
const sash = "M20 145 120 4H161L48 171H20Z";
const stripes = "M43 6H72V169H43ZM108 6H137V169H108Z";
const flanks = "M27 48Q51 71 47 166H26ZM153 48Q129 71 133 166H154Z";
export const aflJerseys = {
  ADE: {
    body: navy, collar: gold, ink: "light",
    panels: [
      { fill: "#d10d28", d: "M26 65H154V91H26ZM26 131H154V148H26Z" },
      { fill: gold, d: "M26 91H154V113H26ZM26 148H154V169H26Z" },
    ],
  },
  BRI: {
    body: "#700927", collar: gold, ink: "light",
    panels: [{ fill: royal, d: "M26 5H154V66H26Z" }],
  },
  CAR: {
    body: "#0a1530", collar: "#080e1b", armhole: "#19263c", ink: "light",
    panels: [{ fill: "#102344", d: "M28 14 90 47 152 14V29L90 62 28 29Z" }],
  },
  COL: {
    body: black, collar: white, armhole: black, ink: "light",
    panels: [{ fill: white, d: stripes }],
  },
  ESS: {
    body: black, collar: red, armhole: black, ink: "light",
    panels: [{ fill: red, d: sash }],
  },
  FRE: {
    body: "#361151", collar: white, armhole: "#3c2055", ink: "dark",
    panels: [{ fill: white, d: "M24 32 90 74 156 32V48L90 90 24 48ZM24 58 90 100 156 58V74L90 116 24 74Z" }],
  },
  GEE: {
    body: navy, collar: navy, armhole: white, ink: "light",
    panels: [{ fill: white, d: "M26 41H154V68H26ZM26 95H154V122H26ZM26 149H154V169H26Z" }],
  },
  GCS: {
    body: "#df0b23", collar: gold, ink: "light",
    panels: [{ fill: gold, d: flanks }],
  },
  GWS: {
    body: "#26272a", collar: "#df6109", armhole: "#242528", ink: "light",
    panels: [{ fill: "#ff790f", d: "M26 5H154V56L26 83Z" }],
  },
  HAW: {
    body: "#45271a", collar: "#48260f", armhole: gold, ink: "light",
    panels: [{ fill: gold, d: stripes }],
  },
  MEL: {
    body: "#0b1934", collar: "#ba1025", armhole: red, ink: "light",
    panels: [{ fill: red, d: "M26 5H154V45L90 87 26 45Z" }],
  },
  NME: {
    body: "#063da9", collar: royal, ink: "light",
    panels: [{ fill: white, d: stripes }],
  },
  POR: {
    body: black, collar: white, ink: "dark",
    panels: [
      { fill: white, d: "M28 7 90 73 152 7V37L90 108 28 37Z" },
      { fill: "#00a5ae", d: "M35 5 90 54 145 5V20L90 85 35 20Z" },
    ],
  },
  RIC: {
    body: black, collar: gold, ink: "dark",
    panels: [{ fill: gold, d: sash }],
  },
  STK: {
    body: white, collar: white, ink: "dark",
    panels: [
      { fill: "#dd0b20", d: "M26 5H72V169H26Z" },
      { fill: black, d: "M108 5H154V169H108Z" },
    ],
  },
  SYD: {
    body: white, collar: "#cc0b21", armhole: white, ink: "dark",
    panels: [{ fill: red, d: "M26 5H154V75Q145 69 139 62Q129 70 122 90Q119 83 114 80Q111 87 110 90Q97 73 80 65Q84 77 83 86Q76 82 69 80Q59 88 53 104Q45 91 32 80L26 78Z" }],
  },
  WCE: {
    body: "#063897", collar: royal, ink: "light",
    panels: [{ fill: gold, d: "M26 5H77Q83 57 37 116L26 126ZM154 5H103Q97 57 143 116L154 126Z" }],
  },
  WBD: {
    body: royal, collar: "#072871", ink: "light",
    panels: [
      { fill: red, d: "M26 67H154V93H26Z" },
      { fill: white, d: "M26 93H154V116H26Z" },
    ],
  },
} as const satisfies Record<string, Guernsey>;

export function aflJersey(team?: string) {
  const identity = teamColours("afl", team);
  if (!identity || !Object.hasOwn(aflJerseys, identity.key)) return undefined;
  const key = identity.key as keyof typeof aflJerseys;
  const design: Guernsey = aflJerseys[key];
  return { key, ...design };
}
