"use client";
import { sportDisplayName } from "@/core/customer-sports";
import Link from "next/link";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { packShopHref } from "@/core/pack-presentation";
import type { CollectionRecord } from "@/core/profile-overview";
import { SportNavigation } from "./sport-navigation";
import { NavigationShortcut } from "./navigation-shortcut";
import { LightSweep } from "./startup-loading";
import type { FantasyState } from "@/core/fantasy";
import type { PrivateAccountSummary } from "@/core/profile-overview";
import { RarityCounts } from "./rarity-counts";
import { useSport } from "./sport-context";
import { LogoutControls } from "./account-navigation";
import { useWorkspaceWallet } from "./use-workspace-wallet";
import { MemberAvatar } from "./member-avatar";
import { useEnvironmentPresentation } from "./environment-context";
export function ProfileOverview({
  data,
  account,
}: {
  data: Pick<FantasyState, "user_id" | "team_name" | "members">;
  account?: PrivateAccountSummary;
  onRefresh?: () => void;
}) {
  const { sport } = useSport();
  const { commercialSurface, publicCustomer } = useEnvironmentPresentation();
  const wallet = useWorkspaceWallet(
    data.user_id,
    Boolean(commercialSurface || publicCustomer),
  );
  const displayName =
    account?.displayName ||
    data.team_name ||
    data.members.find((m) => m.id === data.user_id)?.name ||
    "Your profile";
  const [record, setRecord] = useState<CollectionRecord | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const summary =
    record?.member === data.user_id && record.sport === sport ? record : null;
  useEffect(() => {
    const c = new AbortController();
    setRecord(null);
    setError("");
    void boundedFetch(`/api/profile/collection-record?sport=${sport}`, {
      cache: "no-store",
      signal: c.signal,
    })
      .then(async (r) => {
        const value = await r.json();
        if (!r.ok || value.member !== data.user_id || value.sport !== sport)
          throw Error(
            "Your collection summary could not be loaded. Please retry.",
          );
        if (!c.signal.aborted) setRecord(value);
      })
      .catch(() => {
        if (!c.signal.aborted)
          setError(
            "Your collection summary could not be loaded. Please retry.",
          );
      });
    return () => c.abort();
  }, [sport, data.user_id, attempt]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setAttempt((n) => n + 1);
    };
    const events = [
      "docked-app-resume",
      "docked-market-changed",
      "docked:offers-updated",
      "focus",
      "online",
    ];
    events.forEach((e) => window.addEventListener(e, refresh));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      events.forEach((e) => window.removeEventListener(e, refresh));
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return (
    <div className="profile-overview">
      <header className="profile-overview-header">
        <MemberAvatar
          profile={{
            displayName,
            avatarUrl: account?.avatarUrl ?? null,
            isOfficial: false,
          }}
          size={76}
        />
        <div>
          <h1>{displayName}</h1>
          {account?.handle && <p>@{account.handle}</p>}
          {data.team_name && data.team_name !== displayName && (
            <p>{data.team_name}</p>
          )}
          <p>Your profile · {sportDisplayName(sport)}</p>
        </div>
        <div className="profile-header-actions">
          <Link className="pack-control secondary" href="/profile?tab=about">
            Edit profile
          </Link>
          <Link className="pack-control secondary" href={packShopHref(sport)}>
            Packs
          </Link>
        </div>
      </header>
      <section
        className="fantasy-panel profile-wallet"
        aria-labelledby="profile-wallet-title"
      >
        <h2 id="profile-wallet-title">
          {commercialSurface || publicCustomer
            ? "DOCKED Credits"
            : "Test wallet"}
        </h2>
        {(commercialSurface || publicCustomer) && (
          <p aria-live="polite">
            {wallet.value ? (
              <>
                <strong>{wallet.value.balance.toLocaleString("en-AU")}</strong>{" "}
                available to spend
              </>
            ) : (
              wallet.status || "Balance unavailable"
            )}
            {wallet.value && wallet.status && <small> · {wallet.status}</small>}
          </p>
        )}
        <div className="actions">
          <Link
            className="pack-control primary"
            href={
              commercialSurface
                ? "/fantasy/test-wallet#add-credits"
                : "/fantasy/test-wallet"
            }
          >
            {commercialSurface ? "Add Credits" : "Open wallet"}
          </Link>
          {commercialSurface && (
            <Link href="/fantasy/test-wallet#credit-history">
              Transaction history
            </Link>
          )}
        </div>
      </section>
      <section className="fantasy-panel">
        <h2>Collection & record</h2>
        <SportNavigation />
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
          </div>
        ) : !summary ? (
          <LightSweep compact label="Loading your collection summary…" />
        ) : (
          <>
            <div className="profile-record-stats">
              <Link href={`/fantasy/cards?sport=${sport}`}>
                <strong>{summary.total.toLocaleString()}</strong>
                <span>Cards</span>
              </Link>
              <Link href={`/fantasy/results?sport=${sport}`}>
                <strong>{summary.entries.toLocaleString()}</strong>
                <span>Entries</span>
              </Link>
              <Link href={packShopHref(sport, "history")}>
                <strong>{summary.opened.toLocaleString()}</strong>
                <span>Packs opened</span>
              </Link>
            </div>
            <RarityCounts counts={summary.counts} sport={sport} />
          </>
        )}
        <div className="actions">
          <NavigationShortcut compact href={`/fantasy/cards?sport=${sport}`}>
            My Collection
          </NavigationShortcut>
          <NavigationShortcut
            compact
            icon="edge"
            href={`/fantasy/results?sport=${sport}`}
          >
            View Rankings
          </NavigationShortcut>
          <NavigationShortcut compact href={packShopHref(sport, "history")}>
            {sportDisplayName(sport)} Pack History
          </NavigationShortcut>
        </div>
      </section>
      <div className="profile-private-panels">
        <section className="fantasy-panel">
          <h2>
            Account details <span className="small-note">Private</span>
          </h2>
          <p className="small-note">Visible only to you</p>
          <dl>
            <dt>Email</dt>
            <dd>{account?.maskedEmail ?? "Email unavailable"}</dd>
            <dt>Email verification</dt>
            <dd>
              {account?.emailVerified === true
                ? "Verified"
                : account?.emailVerified === false
                  ? "Not verified"
                  : "Status unavailable"}
            </dd>
          </dl>
          <NavigationShortcut compact href="/profile/identity-verification">
            Identity verification
          </NavigationShortcut>
        </section>
        <section className="fantasy-panel">
          <h2>Settings</h2>
          <nav className="profile-shortcuts" aria-label="Profile settings">
            <NavigationShortcut compact icon="settings" href="/dashboard">
              Account settings
            </NavigationShortcut>
            <NavigationShortcut compact icon="shield" href="/mfa">
              Security
            </NavigationShortcut>
            <NavigationShortcut
              compact
              icon="bell"
              href="/fantasy/social?settings=alerts"
            >
              Notification preferences
            </NavigationShortcut>
            <NavigationShortcut compact icon="info" href="/help">
              Help &amp; Support
            </NavigationShortcut>
            <NavigationShortcut compact icon="shield" href="/privacy">
              Privacy and legal
            </NavigationShortcut>
            <NavigationShortcut compact icon="feed" href="/profile/withdrawals">
              Withdrawals
            </NavigationShortcut>
            <NavigationShortcut compact icon="profile" href="/profile">
              Social profile
            </NavigationShortcut>
            <span id="profile-install-slot" />
            {account?.staffRole && (
              <NavigationShortcut
                compact
                icon="shield"
                href={
                  account.staffRole === "owner" ? "/admin/operations" : "/admin"
                }
              >
                {account.staffRole === "owner"
                  ? "Owner dashboard"
                  : "Staff dashboard"}
              </NavigationShortcut>
            )}
          </nav>
        </section>
      </div>
      <LogoutControls />
    </div>
  );
}
