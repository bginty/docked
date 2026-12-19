import { productName } from "../brand/customer-brand";
import type { ReactNode } from "react";
import { config } from "@/server/config";
import { FantasyLogo } from "./fantasy-brand";
import "./account-entry.css";
import { StartupReady } from "./startup-loading";

export function AppAuthShell({ children, customer = false }: { children: ReactNode; customer?: boolean }) {
  const settings = config();
  const beta = process.env.DOCKED_RELEASE_CHANNEL === "beta";
  return (
    <section className="app-auth-surface" data-customer-ui={customer ? "" : undefined} aria-label={`${productName} account`}>
      <StartupReady />
      <header className="app-auth-brand">
        <FantasyLogo />
        {(beta || !settings.production) && (
          <span className="app-auth-preview">{beta ? "BETA" : "PREVIEW"}</span>
        )}
      </header>
      <div className="app-auth-content">
        {settings.reviewOnly && (
          <p className="app-auth-hint" role="status">
            PROTECTED APPLICATION REVIEW · Accounts and email are disabled. This
            is not the live beta.
          </p>
        )}
        {children}
      </div>
    </section>
  );
}
