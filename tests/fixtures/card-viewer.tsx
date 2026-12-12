import { createRoot } from "react-dom/client";
import { EnvironmentProvider, useEnvironmentPresentation } from "../../src/components/environment-context";
import { useState } from "react";
import { CollectibleViewer } from "../../src/components/collectible-viewer";
import { FantasyCardArtwork } from "../../src/components/fantasy-card-artwork";
import { futuristicCard } from "./futuristic-data";
const tier = new URLSearchParams(location.search).get("tier") ?? "ULTRA_RARE";
const card = { ...futuristicCard, tier };
function Fixture() {
  const env = useEnvironmentPresentation();
  const commercial = new URLSearchParams(location.search).has("commercial");
  const [open, setOpen] = useState(false);
  return (
    <main style={{ padding: 24 }}>
      <h1>Local card viewer acceptance</h1>
      <p>Synthetic scores · no hosted transactions</p>
      <button onClick={() => setOpen(true)}>Open card</button>
      <div id="unchanged-front" style={{ width: 320 }}>
        <FantasyCardArtwork card={card} faceOnly variant="detailed" />
      </div>
      {open && <EnvironmentProvider value={{...env, commercialSurface: commercial}}><CollectibleViewer card={card} onClose={() => setOpen(false)} /></EnvironmentProvider>}
      <div style={{ height: 1500 }}>Scrollable page</div>
    </main>
  );
}
createRoot(document.getElementById("fixture-root")!).render(<Fixture />);
