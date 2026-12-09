import { createRoot } from "react-dom/client";
import { SignupPanel } from "../../src/components/signup-panel";
import { AppAuthForm } from "../../src/components/app-auth-forms";
import { PublicPhoneVerification } from "../../src/components/public-phone-verification";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { FantasyLogo } from "../../src/components/fantasy-brand";

const phone = location.pathname.endsWith("verify-phone");
createRoot(document.getElementById("root")!).render(
  <EnvironmentProvider value={{
    production: true, publicCustomer: true, registrationAvailable: true, invitationAllowed: false,
    emailAvailable: true, accountConfigured: true, reason: null, policyVersions: { terms: "test", privacy: "test" },
  }}>
    <section className="app-auth-surface">
      <header className="app-auth-brand"><FantasyLogo /></header>
      <div className="app-auth-content">
        <SignupPanel welcome={!phone}>
          {phone ? <PublicPhoneVerification /> : <AppAuthForm mode="signup" />}
        </SignupPanel>
      </div>
    </section>
  </EnvironmentProvider>,
);
