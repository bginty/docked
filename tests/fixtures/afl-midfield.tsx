import { createRoot } from "react-dom/client";
import { TeamEditor } from "../../src/components/personal-team";
import { EnvironmentProvider } from "../../src/components/environment-context";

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
    <section className="fantasy-mode">
      <TeamEditor sport="afl" mode="SALARY_CAP" />
    </section>
  </EnvironmentProvider>,
);
