import { renderToStaticMarkup } from "react-dom/server";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import { FoilPackFace } from "../../src/components/foil-pack-face";
import { finishedFoilPack } from "../../src/core/foil-pack-artwork";
import { customerSports } from "../../src/core/customer-sports";

process.stdout.write(renderToStaticMarkup(<>
  <PaidLaunchHome canRegister={false} />
  <div className="test-packs" style={{ width: 100 }}>
    {customerSports.map(sport => {
      const asset = finishedFoilPack({ name: "", sport, count: 9 });
      return asset && <FoilPackFace key={sport} asset={asset} sizes="100px" />;
    })}
  </div>
</>));
