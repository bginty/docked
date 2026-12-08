import { createRoot } from "react-dom/client";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { SportProvider } from "../../src/components/sport-context";
import { CommercialMember } from "../../src/components/commercial-member";
Object.assign(window, { demoPath: location.pathname });
const querySport = new URLSearchParams(location.search).get("sport");
createRoot(document.getElementById("fixture-root")!).render(
  <EnvironmentProvider
    value={{
      production: false,
      registrationAvailable: false,
      emailAvailable: false,
      invitationAllowed: false,
      policyVersions: null,
      accountConfigured: false,
      commercialSurface: true,
      reason: "ISOLATED SYNTHETIC ACCEPTANCE",
    }}
  >
    <SportProvider>
      <CommercialMember
        member={(window as Window & { fixtureMember: string }).fixtureMember}
        sport={querySport === "nfl" || querySport === "nrl" ? querySport : "afl"}
      />
    </SportProvider>
  </EnvironmentProvider>,
);
