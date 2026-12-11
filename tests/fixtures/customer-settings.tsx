import { createRoot } from "react-dom/client";
import { EnvironmentProvider } from "@/components/environment-context";
import { SportProvider } from "@/components/sport-context";
import Settings from "@/app/dashboard/page";
import DeleteAccount from "@/app/dashboard/delete/page";
import Help from "@/app/help/page";

async function mount() {
  const content =
    location.pathname === "/dashboard/delete" ? (
      await DeleteAccount()
    ) : location.pathname === "/help" ? (
      <Help />
    ) : (
      await Settings({ searchParams: Promise.resolve({}) })
    );
  createRoot(document.getElementById("fixture-root")!).render(
    <EnvironmentProvider
      value={{
        production: false,
        accountConfigured: true,
        commercialSurface: true,
        publicCustomer: true,
        registrationAvailable: false,
        emailAvailable: false,
        invitationAllowed: false,
        policyVersions: null,
        reason: "",
      }}
    >
      <SportProvider>{content}</SportProvider>
    </EnvironmentProvider>,
  );
}
void mount();
