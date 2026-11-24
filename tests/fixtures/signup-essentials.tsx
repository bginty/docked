import { createRoot } from "react-dom/client";
import { AppOnboardingForm } from "../../src/components/app-auth-forms";
import { EnvironmentProvider } from "../../src/components/environment-context";

const scenario = new URLSearchParams(location.search).get("scenario");
const missing = scenario === "needs-consent";
createRoot(document.getElementById("root")!).render(
  <EnvironmentProvider
    value={{
      production: true,
      registrationAvailable: false,
      emailAvailable: true,
      invitationAllowed: false,
      accountConfigured: true,
      reason: null,
      policyVersions: { terms: "fixture-terms", privacy: "fixture-privacy" },
    }}
  >
    <AppOnboardingForm
      essentialsOnly={scenario !== "edit"}
      usernameRequired={missing}
      legalRequired={missing}
      termsHref="/commercial-policy"
      minimumAge={18}
      preferences={{
        username: missing ? "" : "existing_member",
        country: missing ? "" : "AU",
        state: missing ? "" : "NSW",
        timezone: "Australia/Sydney",
        sports: ["afl"],
        interests: "both",
        followedMembers: true,
        replies: false,
        officialEdges: false,
      }}
    />
  </EnvironmentProvider>,
);
