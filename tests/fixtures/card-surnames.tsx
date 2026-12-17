import {createRoot} from "react-dom/client";
import { FantasyCardArtwork } from "../../src/components/fantasy-card-artwork";
import { futuristicCard } from "./futuristic-data";

const examples = [
  {name:"Charlie West",sport:"afl",tier:"ULTRA_RARE", team:"COL",position:"RUC",eligible_positions:["RUC","FWD"]},
  {name:"Matt Ellis-Jones",sport:"nrl",tier:"LEGENDARY", team:"BRI",position:"WFB",eligible_positions:["WFB","CTR"]},
  {name:"Matt Whitlock",sport:"afl",tier:"ULTRA_RARE",team:"NTH"},
  {name:"Harry Morrison",sport:"afl",tier:"LEGENDARY",team:"HAW"},
  {name:"Jordan Montgomery-Wetherington",sport:"nfl",tier:"CORE",team:"NYJ"},
  {name:"Taylor McBride",sport:"nfl",tier:"RARE", team:"ARI"},
];
createRoot(document.getElementById("root")!).render(<main className="owned-collection">
  <div className="owned-grid">{examples.map(p=><div key={p.name} className="owned-tile">
    <FantasyCardArtwork faceOnly card={{...futuristicCard,...p}} />
  </div>)}</div>
</main>);
