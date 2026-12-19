import { createRoot } from "react-dom/client";
import { AppearanceSwitch } from "../../src/components/appearance-switch";
import { MarketSwapOffer } from "../../src/components/market-swap-offer";
import { PlayerJersey } from "../../src/components/player-jersey";
import { customerAppearance } from "../../src/core/customer-appearance";

createRoot(document.getElementById("root")!).render(<div className="community-shell"><div className="app-content">
  <AppearanceSwitch initial={customerAppearance(document.documentElement.dataset.appearance)} />
  <MarketSwapOffer member="fixture" sport="afl" fee={0} name="Listed player" copy="Rare #7" requested="target" cards={[]} busy={false}
    parent={location.search === "?counter" ? "offer-1" : undefined}
    send={input => { document.getElementById("sent")!.textContent = JSON.stringify(input); }} />
  <output id="sent" />
  <div aria-label="Rugby jersey"><PlayerJersey card={{sport:"nrl",team:"BRI"}} /></div>
  <div aria-label="Aussie Rules guernsey"><PlayerJersey card={{sport:"afl",team:"GWS"}} /></div>
</div></div>);
