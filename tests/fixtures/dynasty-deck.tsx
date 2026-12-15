import { createRoot } from "react-dom/client";
import { Review } from "./dynasty-phone-review";
import { AppAuthForm } from "../../src/components/app-auth-forms";
import { FantasyLogo } from "../../src/components/fantasy-brand";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import { WelcomeSignupPanel } from "../../src/components/signup-panel";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { FoilPackFace } from "../../src/components/foil-pack-face";
import { finishedFoilPack } from "../../src/core/foil-pack-artwork";
import { dynastyDeckPreview } from "../../src/brand/customer-brand";
import { PackShop } from "../../src/components/pack-shop";
import type { PackShopState } from "../../src/core/pack-shop-state";

if (!dynastyDeckPreview)
  throw Error("Enable the Dynasty Deck preview flag for this fixture.");

function ShopProof() {
  const fixture = (window as Window & { shopProof?: PackShopState }).shopProof;
  if (!fixture) throw Error("Requires an offline pack fixture.");
  return (
    <main
      data-customer-ui=""
      style={{ padding: "16px", maxWidth: 480, margin: "auto" }}
    >
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 14,
          textAlign: "right",
          marginBottom: 20,
        }}
      >
        <FantasyLogo />
        <small>Sample balance</small>
      </header>
      <PackShop
        state={fixture}
        busy={false}
        recovery={false}
        creditStore={null}
        refresh={async () => fixture}
        purchase={async () => {
          throw Error("Offline proof");
        }}
        open={() => {
          throw Error("Offline proof");
        }}
      />
    </main>
  );
}

function Registration() {
  return (
    <EnvironmentProvider
      value={{
        production: false,
        commercialSurface: true,
        publicCustomer: true,
        accountConfigured: false,
        emailAvailable: false,
        registrationAvailable: false,
        invitationAllowed: false,
        policyVersions: null,
        reason: null,
      }}
    >
      <section className="app-auth-surface" data-customer-ui="">
        <header className="app-auth-brand">
          <FantasyLogo />
        </header>
        <div className="app-auth-content">
          {location.pathname === "/login" ? (
            <AppAuthForm mode="login" />
          ) : (
            <WelcomeSignupPanel>
              <AppAuthForm mode="signup" friendPacks />
            </WelcomeSignupPanel>
          )}
        </div>
      </section>
    </EnvironmentProvider>
  );
}

function PackSheet() {
  const packs = [
    { core: true, sport: "afl" },
    { sport: "nfl" },
    { premium: true, sport: "nrl" },
  ];
  return (
    <div
      style={{
        background: "radial-gradient(ellipse at top, #143964, #040d20 85%)",
        padding: "40px 24px",
      }}
    >
      <div style={{ width: 240, margin: "auto" }}>
        <FantasyLogo />
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3,1fr)",
          alignItems: "center",
          gap: 16,
          marginTop: 34,
        }}
      >
        {packs.map((p) => (
          <FoilPackFace
            key={p.sport}
            asset={finishedFoilPack({ ...p, name: "", count: 9 })!}
            sizes="240px"
          />
        ))}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  location.search === "?phone" ? (
    <Review account={<Registration />} />
  ) : location.pathname === "/shop" ? (
    <ShopProof />
  ) : location.pathname === "/signup" ? (
    <Registration />
  ) : location.pathname === "/packs" ? (
    <PackSheet />
  ) : (
    <PaidLaunchHome canRegister />
  ),
);
