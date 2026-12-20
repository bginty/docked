"use client";
import { customerSportNames, type CustomerSport } from "@/core/customer-sports";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  lazy,
  Suspense,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { boundedFetch } from "@/core/bounded-request";
import { useEnvironmentPresentation } from "./environment-context";
import { permittedSports, type DirectorySport } from "@/core/sport-directory";
import type { SportPreferences } from "@/core/sport-preferences";
import { useSportPreferences } from "./use-sport-preferences";
import { isPublicSport } from "@/core/public-customer";
const PublicGameplay = lazy(() =>
  import("./public-gameplay").then((m) => ({ default: m.PublicGameplay })),
);
const NbaBetaScreen = lazy(() =>
  import("./nba-beta-screen").then((m) => ({ default: m.NbaBetaScreen })),
);
const SportBetaCommerce = lazy(() =>
  import("./sport-beta-commerce").then((m) => ({
    default: m.SportBetaCommerce,
  })),
);
import { isBetaSport, type BetaSport } from "@/core/sports-private-beta";
import {
  activeSportCookie,
  isHiddenWorkspaceSport,
  workspaceSport,
} from "@/core/workspace-sport";
const sportQueryKeys = [
  "competition",
  "team",
  "position",
  "rarity",
  "page",
  "search",
  "week",
  "season",
  "mode",
  "series",
  "round",
  "period",
  "cursor",
  "community",
];
const marketSportKeys = [
  "q", "listing", "sale", "sell", "give", "swapPage", "swapSport", "swapSearch",
  "swapRarity", "swapPosition", "inventoryPage", "offerRoom", "focus",
];
function resetSportFilters(url: URL) {
  for (const key of sportQueryKeys) url.searchParams.delete(key);
  if (url.pathname === "/fantasy/market")
    for (const key of marketSportKeys) url.searchParams.delete(key);
}
const sports = {
  nfl: customerSportNames.nfl,
  football: "EPL",
  afl: customerSportNames.afl,
  nrl: customerSportNames.nrl,
  basketball: "NBA",
} as const;
type Sport = keyof typeof sports;
const valid = (value: string | null): value is Sport =>
  !!value && Object.hasOwn(sports, value);
const SportContext = createContext({
  sport: "nfl" as Sport,
  change: (_sport: Sport) => {},
  notice: "",
  directory: [] as DirectorySport[],
  preferences: null as SportPreferences | null,
  pin: (_ids: CustomerSport[]) => {},
  syncNotice: "",
  ready: true,
  nba: false,
  beta: [] as BetaSport[],
  capabilitiesReady: false,
  capabilitiesError: false,
  retryCapabilities: () => {},
});
export function SportProvider({ children }: { children: ReactNode }) {
  const { publicCustomer } = useEnvironmentPresentation();
  const path = usePathname();
  const [search, setSearch] = useState("");
  const router = useRouter();
  const [sport, setSport] = useState<Sport>("nfl"),
    [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [directory, setDirectory] = useState<DirectorySport[]>([]);
  const { preferences, restore, version, pin, remember, syncNotice } = useSportPreferences();
  const [beta, setBeta] = useState<BetaSport[]>([]);
  const nba = beta.includes("basketball");
  const [capabilitiesReady, setCapabilitiesReady] = useState(false);
  const [capabilitiesError, setCapabilitiesError] = useState(false);
  const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  // Administration uses its own permission-scoped data, not member beta sport APIs.
  const memberArea = /^\/(fantasy|profile|dashboard)(\/|$)/.test(path);
  const applyAccess = useEffectEvent((allowed: unknown, stored: SportPreferences | undefined, at: number) => {
    const available = Array.isArray(allowed) ? permittedSports(allowed, !!publicCustomer) : [];
    setDirectory(available);
    setBeta(available.flatMap(({ id }) => isBetaSport(id) ? [id] : []));
    const account = restore(stored, at);
    const requested = new URLSearchParams(location.search).get("sport");
    const canUse = (id: unknown) => available.find(s => s.id === id)?.id;
    // A direct sport link wins on entry. A background permission check must
    // not interrupt an active team edit or replay an old selection.
    const initial = !capabilitiesReady || account?.accountId !== preferences?.accountId;
    let newAccount = false;
    if (initial && account) {
      try {
        const previous = localStorage.getItem("dynasty:sport-account");
        newAccount = !!previous && previous !== account.accountId;
        localStorage.setItem("dynasty:sport-account", account.accountId);
      } catch {}
    }
    const next = canUse(requested) ?? (initial && !requested ? canUse(account?.selected) : undefined)
      ?? (newAccount ? undefined : canUse(sport)) ?? available[0]?.id;
    if (next && next !== sport) activate(next);
  });
  useEffect(() => {
    const clear = () => setNotice("");
    window.addEventListener("docked:sport-draft-clean", clear);
    return () => window.removeEventListener("docked:sport-draft-clean", clear);
  }, []);
  useEffect(() => {
    let disposed = false;
    if (!memberArea) {
      setBeta([]);
      setDirectory([]);
      setCapabilitiesReady(true);
      setCapabilitiesError(false);
      return;
    }
    let current: AbortController | undefined;
    let inFlight = false;
    setCapabilitiesReady(false);
    const read = async () => {
      if (inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      current = controller;
      const at = version();
      try {
        // This existing endpoint includes NBA as well as AFL/NRL. One request
        // per workspace lifetime avoids duplicate auth/DB work on every tab.
        const r = await boundedFetch(
          publicCustomer ? "/api/public-gameplay" : "/api/sports-beta",
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (!r.ok && ![401, 403].includes(r.status))
          throw Error("Sport access unavailable");
        const data = r.ok ? await r.json() : {};
        if (!disposed) {
          applyAccess(data.allowed, data.sportPreferences, at);
          setCapabilitiesError(false);
        }
      } catch {
        if (!disposed) setCapabilitiesError(true);
      } finally {
        inFlight = false;
        if (!disposed) setCapabilitiesReady(true);
      }
    };
    const resume = () => {
      if (document.visibilityState === "visible") void read();
    };
    void read();
    window.addEventListener("online", resume);
    window.addEventListener("docked-app-resume", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      disposed = true;
      current?.abort();
      window.removeEventListener("online", resume);
      window.removeEventListener("docked-app-resume", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [memberArea, capabilityAttempt, publicCustomer, version]);
  useEffect(() => {
    const read = () => {
      const requested = new URLSearchParams(location.search).get("sport");
      // Unsupported deep links remain explicit instead of displaying another sport's data.
      let saved: string | null = null;
      try {
        saved = localStorage.getItem("docked:active-sport");
      } catch {}
      let cookie: string | undefined;
      try {
        cookie = document.cookie
          .split("; ")
          .find((v) => v.startsWith(`${activeSportCookie}=`))
          ?.split("=")[1];
      } catch {}
      const linked = workspaceSport(
        requested,
        cookie ?? (valid(saved) ? saved : undefined),
      );
      const permitted = (value: string | null) => directory.find(s => s.id === value)?.id;
      // Sport-specific Lounge rooms follow the same workspace. General chat
      // and attachments retain their own room and card bindings.
      const params = new URLSearchParams(location.search);
      const room = path === "/fantasy/social" && !params.has("shareCard")
        ? permitted(params.get("channel")) : undefined;
      const selected = room ?? permitted(linked) ?? directory[0]?.id ?? linked;
      setSport(selected);
      if (isHiddenWorkspaceSport(requested) || (requested && !room && selected !== linked)) {
        const url = new URL(location.href);
        resetSportFilters(url);
        url.searchParams.set("sport", selected);
        history.replaceState(null, "", url);
      }
      if (isHiddenWorkspaceSport(saved)) {
        try {
          localStorage.setItem("docked:active-sport", selected);
        } catch {}
      }
      if (capabilitiesReady)
        document.cookie = `${activeSportCookie}=${selected}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
      setReady(true);
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [path, search, capabilitiesReady, directory]);
  function change(next: Sport) {
    const entry = directory.find(s => s.id === next);
    if (entry && next !== sport && activate(entry.id)) remember(entry.id);
  }
  function activate(next: CustomerSport) {
    if (
      !window.dispatchEvent(
        new Event("docked:sport-changing", { cancelable: true }),
      )
    ) {
      setNotice("Save or discard your unsent changes before changing sport.");
      return;
    }
    setSport(next);
    setNotice("");
    try {
      localStorage.setItem("docked:active-sport", next);
    } catch {}
    document.cookie = `${activeSportCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    const url = new URL(location.href);
    resetSportFilters(url);
    url.searchParams.set("sport", next);
    history.replaceState(null, "", url);
    if (path === "/fantasy/social") router.refresh();
    // Private sport routes intentionally do not pre-load NFL. Returning to NFL
    // must request its server page, preserving the authenticated shared shell.
    if (
      next === "nfl" &&
      path !== "/fantasy/cards" &&
      path !== "/fantasy/social"
    )
      router.refresh();
    window.dispatchEvent(new Event("docked:sport-changed"));
    return true;
  }
  return (
    <SportContext.Provider
      value={{
        sport,
        change,
        notice,
        directory,
        preferences,
        pin,
        syncNotice,
        ready: ready && (!memberArea || capabilitiesReady),
        nba,
        beta,
        capabilitiesReady,
        capabilitiesError,
        retryCapabilities: () => setCapabilityAttempt((n) => n + 1),
      }}
    >
      <Suspense fallback={null}>
        <SportQueryObserver onChange={setSearch} />
      </Suspense>
      {children}
    </SportContext.Provider>
  );
}
// Query-only navigation must update the selected sport without making the
// shared provider suspend the entire public page during static rendering.
function SportQueryObserver({
  onChange,
}: {
  onChange: (search: string) => void;
}) {
  const search = useSearchParams().toString();
  useEffect(() => onChange(search), [search, onChange]);
  return null;
}
export const useSport = () => useContext(SportContext);
export function SportScope({ children }: { children: ReactNode }) {
  const { publicCustomer } = useEnvironmentPresentation();
  const {
    sport,
    ready,
    directory,
    nba,
    beta,
    capabilitiesReady,
    capabilitiesError,
    retryCapabilities,
  } = useSport();
  const path = usePathname();
  const search = useSearchParams();
  if (!ready) return <p role="status">Loading your sport…</p>;
  if (publicCustomer && !directory.some(entry => entry.id === sport))
    return <p role="status">Sport access is currently unavailable.</p>;
  if (
    publicCustomer &&
    isPublicSport(sport) &&
    ["/fantasy/play", "/fantasy/results", "/fantasy/prizes"].includes(path)
  )
    return (
      <Suspense fallback={<p role="status">Loading competitions…</p>}>
        <PublicGameplay
          key={`${path}:${sport}`}
          sport={sport}
          surface={
            path.endsWith("/results")
              ? "results"
              : path.endsWith("/prizes")
                ? "prizes"
                : "play"
          }
        />
      </Suspense>
    );
  if (publicCustomer) return children;
  if (isBetaSport(sport) && !capabilitiesReady)
    return <p role="status">Checking sport access…</p>;
  if (isBetaSport(sport) && capabilitiesError && !beta.includes(sport))
    return (
      <section className="fantasy-panel">
        <h1>{sports[sport]}</h1>
        <p role="alert">Sport access could not be checked. Please retry.</p>
        <button onClick={retryCapabilities}>Retry</button>
      </section>
    );
  if (
    isBetaSport(sport) &&
    ((sport === "basketball" && nba) || beta.includes(sport))
  ) {
    // The wallet is shared; the pack catalogue remains explicitly sport gated.
    if (path === "/fantasy/test-wallet" && search.get("view") !== "packs")
      return children;
    if (path === "/fantasy/cards" || path === "/fantasy/history")
      return children;
    if (["/fantasy/play", "/fantasy/results", "/fantasy/prizes"].includes(path))
      return (
        <Suspense fallback={<p role="status">Loading your team…</p>}>
          <NbaBetaScreen
            key={`${path}:${sport}`}
            sport={sport}
            surface={
              path.endsWith("/results")
                ? "results"
                : path.endsWith("/prizes")
                  ? "prizes"
                  : "play"
            }
          />
        </Suspense>
      );
    if (path === "/fantasy/test-wallet" || path === "/fantasy/packs")
      return (
        <Suspense fallback={<p role="status">Loading your packs…</p>}>
          <SportBetaCommerce
            key={`${path}:${sport}`}
            sport={sport}
            surface="packs"
          />
        </Suspense>
      );
    if (path === "/fantasy/market")
      return (
        <Suspense fallback={<p role="status">Loading your market…</p>}>
          <SportBetaCommerce
            key={`${path}:${sport}`}
            sport={sport}
            surface="market"
          />
        </Suspense>
      );
    if (path === "/fantasy/social") return children;
    return (
      <section className="fantasy-panel">
        <h1>{sports[sport]} private beta</h1>
        <p>
          Open Play for your team and rankings, Cards for your test collection,
          or Packs and Market for the separately controlled test economy.
        </p>
        <a href={`/fantasy/play?sport=${sport}`}>Open {sports[sport]} Play</a>
      </section>
    );
  }
  return sport === "nfl" ? (
    children
  ) : (
    <section className="fantasy-panel">
      <h1>{sports[sport]} · Coming soon</h1>
      <p>
        This sport is unavailable. Choose American Football to view your cards and
        competitions.
      </p>
    </section>
  );
}
export function useSportDraftGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) window.dispatchEvent(new Event("docked:sport-draft-clean"));
    const guard = (event: Event) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("docked:sport-changing", guard);
    return () => window.removeEventListener("docked:sport-changing", guard);
  }, [dirty]);
}
