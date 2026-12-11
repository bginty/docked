import {createRoot} from "react-dom/client";
import { FantasyCardArtwork } from "../../src/components/fantasy-card-artwork";
import { futuristicCard } from "./futuristic-data";

const examples = [
  {name:"Charlie Example",sport:"afl",tier:"ULTRA_RARE", team:"COL"},
  {name:"Matt Ellis-Jones",sport:"nrl",tier:"LEGENDARY", team:"BRI"},
  {name:"Taylor McBride",sport:"nfl",tier:"RARE", team:"ARI"},
];
createRoot(document.getElementById("root")!).render(<main className="owned-collection">
  <div className="owned-grid">{examples.map(p=><div key={p.name} className="owned-tile">
    <FantasyCardArtwork faceOnly card={{...futuristicCard,...p}} />
  </div>)}</div>
</main>);
