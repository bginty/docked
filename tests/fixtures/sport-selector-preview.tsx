import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { AppShell } from "../../src/components/app-shell";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { Marketplace } from "../../src/components/credit-marketplace";
import { OwnedCollection } from "../../src/components/owned-collection";
import { SportProvider } from "../../src/components/sport-context";

// The existing community fixture adapter reads demoPath for usePathname().
function Preview() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const read = () => setPath(location.pathname);
    const follow = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a");
      if (!link || link.hash) return;
      event.preventDefault();
      if (link.origin === location.origin && link.pathname.startsWith("/fantasy/")) {
        history.pushState(null, "", link.href);
        dispatchEvent(new Event("popstate"));
      }
    };
    window.addEventListener("popstate", read);
    document.addEventListener("click", follow);
    return () => {
      window.removeEventListener("popstate", read);
      document.removeEventListener("click", follow);
    };
  }, []);
  Object.assign(window, { demoPath: path });
  const member = document.body.dataset.member!;
  return (
    <EnvironmentProvider value={{
      production: true, registrationAvailable: false, invitationAllowed: false,
      emailAvailable: false, policyVersions: null, accountConfigured: false,
      reason: "Synthetic sport navigation preview", commercialSurface: true,
      publicCustomer: true, loungeAvailable: true,
    }}>
      <SportProvider>
        <AppShell authenticated member={member}>
          {path === "/fantasy/cards" ? <OwnedCollection member={member} />
            : path === "/fantasy/market" ? <Marketplace member={member} />
              : <p>Sport selector preview · Try Play, Cards or Market.</p>}
        </AppShell>
      </SportProvider>
    </EnvironmentProvider>
  );
}

createRoot(document.getElementById("main")!).render(<Preview />);
