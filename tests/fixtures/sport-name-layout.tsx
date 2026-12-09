import { renderToStaticMarkup } from "react-dom/server";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import { FoilPackFace } from "../../src/components/foil-pack-face";
import { finishedFoilPack } from "../../src/core/foil-pack-artwork";
import { PackArtwork } from "../../src/components/pack-artwork";
import { commercialPackOffers } from "../../src/core/paid-pack-catalogue";
import { customerSports } from "../../src/core/customer-sports";

process.stdout.write(renderToStaticMarkup(<>
  <PaidLaunchHome canRegister={false} />
  <div className="test-packs" style={{ width: 100 }}>
    {customerSports.map(sport => {
      const asset = finishedFoilPack({ name: "", sport, count: 9 });
      return asset && <FoilPackFace key={sport} asset={asset} sizes="100px" />;
    })}
  </div>
  <section className="test-wallet pack-wallet">
    <section className="pack-shop">
      {(["PREMIUM", "STANDARD"] as const).map(tier => (
        <section className="pack-family" data-family={tier} key={tier}>
          <div className="pack-product-grid">
            {commercialPackOffers.filter(offer => offer.type === tier).map(offer => (
              <article className="pack-product" key={offer.id}>
                <PackArtwork sport="nfl" name={offer.name} count={offer.cards} premium={tier === "PREMIUM"} presentation="catalogue" />
                <h3>{offer.name}</h3>
                <p>{offer.cards} {offer.cards === 1 ? "card" : "cards"}</p>
                <p className="pack-price"><strong>{offer.priceCredits.toLocaleString("en-AU")}</strong> Docked Credits</p>
                <button className="pack-control primary">Buy {tier === "PREMIUM" ? "Premium" : "Standard"}</button>
              </article>
            ))}
          </div>
        </section>
      ))}
      <PackArtwork name="Core pack" sport="nfl" count={3} core compact />
      <PackArtwork name="Starter Pack" sport="nfl" count={4} core compact />
    </section>
  </section>
</>));
