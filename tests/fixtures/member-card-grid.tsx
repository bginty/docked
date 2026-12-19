import { createRoot } from "react-dom/client";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { SportProvider } from "../../src/components/sport-context";
import { OwnedCollection } from "../../src/components/owned-collection";

Object.assign(window, { demoPath: "/fantasy/cards" });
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
      publicCustomer: true,
      reason: "ISOLATED SYNTHETIC ACCEPTANCE",
    }}
  >
    <SportProvider>
      <OwnedCollection member="local-owner" />
    </SportProvider>
  </EnvironmentProvider>,
);
