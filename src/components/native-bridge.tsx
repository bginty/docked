"use client";
import { productName } from "../brand/customer-brand";
import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  nativeAppRoute,
  nativeAuthCallback,
  iosVerificationPath,
  openIosVerification,
  nativeDeepLink,
  nativeSessionDestination,
  nativeAuthenticationScreen,
  nativeRefreshAllowed,
} from "@/core/native-navigation";
import { brand } from "@/brand/brand";
import { topModal } from "@/core/modal-lifecycle";
import { nativeListenerScope } from "@/core/native-listener-scope";
import { nativeReplyHref } from "@/core/lounge-native-push";
import { observeNativeOpen } from "./count-native-open";
import { NativeOpenPrompt } from "./native-open-prompt";
function enteringApp(path: string) {
  return Boolean(nativeAppRoute(path)) || nativeAuthenticationScreen(path);
}
export function isDockedNative() {
  return (
    typeof window !== "undefined" &&
    !!(
      window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }
    ).Capacitor?.isNativePlatform?.()
  );
}
function notifyNativeResume() {
  window.dispatchEvent(new Event("docked-native-resume"));
  window.dispatchEvent(new Event("docked-app-resume"));
}
export function NativeBridge({ countOpens = false }: { countOpens?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const currentPath = useRef(pathname);
  const pendingForeground = useRef(false);
  const openCheck = useRef(0);
  const [promptFor, setPromptFor] = useState<string | null>(null);
  const checkOpen = useCallback((active: boolean) => {
    const generation = ++openCheck.current;
    pendingForeground.current = active && enteringApp(currentPath.current);
    if (pendingForeground.current) return;
    void observeNativeOpen(active).then(member => {
      if (generation === openCheck.current && member !== undefined) setPromptFor(member);
    });
  }, []);
  useEffect(() => {
    currentPath.current = pathname;
    if (enteringApp(pathname)) {
      openCheck.current++;
      setPromptFor(null);
    } else if (pendingForeground.current) {
      checkOpen(true);
    }
  }, [pathname, checkOpen]);
  const [native, setNative] = useState(false),
    [online, setOnline] = useState(true),
    [message, setMessage] = useState("");
  useEffect(() => {
    if (!isDockedNative()) return;
    setNative(true);
    document.documentElement.classList.add("docked-native");
    let alive = true;
    let lastConnected: boolean | undefined;
    const cleanup: (() => void)[] = [];
    const listeners = nativeListenerScope();
    cleanup.push(() => listeners.close());
    const external = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor || anchor.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(anchor.href);
      } catch {
        return;
      }
      if (url.origin === location.origin) {
        // Open the contact page in a browser that can hand mailto links to a mail app.
        if (url.pathname === "/refund-help") {
          event.preventDefault();
          void import("@capacitor/browser")
            .then(({ Browser }) => Browser.open({ url: url.href, toolbarColor: brand.colors.navy }))
            .catch(() => router.push("/refund-help"));
          return;
        }
        const appRoute = nativeAppRoute(url.pathname, url.search);
        if (appRoute) {
          event.preventDefault();
          router.push(appRoute);
        }
        return;
      }
      if (url.protocol !== "https:" || url.username || url.password) {
        event.preventDefault();
        setMessage(
          url.protocol === "mailto:"
            ? "Use the support address shown on the page in your email app."
            : `This link type is not supported in ${productName}.`,
        );
        return;
      }
      event.preventDefault();
      void import("@capacitor/browser")
        .then(({ Browser }) =>
          Browser.open({ url: url.href, toolbarColor: brand.colors.navy }),
        )
        .catch(() =>
          setMessage("The external browser could not open this link."),
        );
    };
    document.addEventListener("click", external);
    if (Capacitor.isPluginAvailable("PushNotifications")) {
      void import("@capacitor/push-notifications").then(({PushNotifications}) =>
        listeners.track(PushNotifications.addListener("pushNotificationActionPerformed", action => {
          if (!alive) return;
          if (["market-offer", "market-chat"].includes(action.notification.data?.kind)) {
            const href = nativeReplyHref(action.notification.data);
            if (href.startsWith("/app/open-trade?")) {
              // A notification can arrive while Next is mounting the market,
              // or while another conversation is open. Navigate with both IDs.
              window.location.assign(href);
            }
          } else if (action.notification.data?.kind === "lounge-direct") {
            window.location.assign(nativeReplyHref(action.notification.data));
          } else if (["lounge-reply", "lounge-giveaway", "lounge-mention", "lounge-community"].includes(action.notification.data?.kind)) router.push(nativeReplyHref(action.notification.data));
        }))
      ).catch(() => {});
      const registerDevice = () => { void import("./native-lounge-alerts").then(m =>
        Promise.allSettled([m.refreshNativeLoungeDevice(), m.refreshNativeLoungeDevice("market-offer"), m.refreshNativeLoungeDevice("market-chat"), m.refreshNativeLoungeDevice("direct-chat")])).catch(() => {}); };
      registerDevice();
      window.addEventListener("docked-native-resume", registerDevice);
      cleanup.push(() => window.removeEventListener("docked-native-resume", registerDevice));
    }
    cleanup.push(() => document.removeEventListener("click", external));
    void Promise.all([
      import("@capacitor/app"),
      import("@capacitor/network"),
      import("@capacitor/splash-screen"),
    ])
      .then(async ([{ App }, { Network }, { SplashScreen }]) => {
        async function open(value: string, fromLaunchUrl = false) {
          if (Capacitor.getPlatform() === "ios") {
            const verification = iosVerificationPath(value, window.location.origin);
            if (verification) {
              const current = iosVerificationPath(window.location.href, window.location.origin) ?? currentPath.current;
              try {
                if (await openIosVerification(verification, fromLaunchUrl, current, window.sessionStorage) && alive)
                  window.location.replace(verification);
              } catch {
                // Without tab storage a retained cold URL cannot safely be replayed.
                if (!fromLaunchUrl && current !== verification && alive) window.location.replace(verification);
              }
              return;
            }
          }
          const route = nativeDeepLink(value, window.location.origin);
          if (route) router.push(route);
          else {
            const callback = nativeAuthCallback(value);
            // A normal same-origin callback exchange still needs the original PKCE cookie.
            if (callback) window.location.assign(callback);
            else
              setMessage(
                `This link cannot be opened in ${productName}. No session or price was imported.`,
              );
          }
        }
        let receivedStateChange = false;
        await Promise.all([
          listeners.track(
            App.addListener("appUrlOpen", ({ url }) => {
              if (alive) void open(url);
            }),
          ),
          Capacitor.getPlatform() === "android" && listeners.track(
            App.addListener("backButton", ({ canGoBack }) => {
              if (!alive) return;
              const panel =
                topModal() ??
                [
                  ...document.querySelectorAll<HTMLDialogElement>(
                    "dialog[open]",
                  ),
                ].at(-1);
              if (panel) {
                panel.dispatchEvent(new Event("cancel", { cancelable: true }));
                return;
              }
              if (canGoBack) router.back();
              else void App.minimizeApp();
            }),
          ),
          listeners.track(
            App.addListener("appStateChange", ({ isActive }) => {
              receivedStateChange = true;
              if (alive && countOpens) checkOpen(isActive);
              if (alive && isActive) {
                if (nativeRefreshAllowed(currentPath.current, "resume"))
                  router.refresh();
                notifyNativeResume();
              }
            }),
          ),
          listeners.track(
            Network.addListener("networkStatusChange", (status) => {
              if (alive) {
                const previous = lastConnected;
                lastConnected = status.connected;
                setOnline(status.connected);
                if (
                  nativeRefreshAllowed(
                    currentPath.current,
                    "network",
                    previous,
                    status.connected,
                  )
                ) {
                  router.refresh();
                  notifyNativeResume();
                }
              }
            }),
          ),
        ]);
        if (!alive) return;
        if (countOpens) {
          void App.getState().then(({ isActive }) => {
            if (alive && !receivedStateChange) checkOpen(isActive);
          }).catch(() => {});
        }
        const connection = await Network.getStatus();
        if (!alive) return;
        lastConnected ??= connection.connected;
        setOnline(connection.connected);
        const launch = await App.getLaunchUrl();
        if (!alive) return;
        if (launch?.url) await open(launch.url, true);
        await SplashScreen.hide();
      })
      .catch(() => {
        if (alive)
          setMessage(
            "A native capability is unavailable. Existing web controls remain available.",
          );
      });
    return () => {
      alive = false;
      openCheck.current++;
      for (const remove of cleanup) remove();
      document.documentElement.classList.remove("docked-native");
    };
  }, [router, countOpens, checkOpen]);
  useEffect(() => {
    if (!isDockedNative()) return;
    const mapped = nativeAppRoute(pathname, location.search);
    if (mapped) {
      router.replace(mapped);
      return;
    }
    const controller = new AbortController();
    let checking = false;
    async function checkSession() {
      if (checking || !navigator.onLine || nativeAuthenticationScreen(pathname))
        return;
      checking = true;
      try {
        const response = await fetch("/api/app-session", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const destination = nativeSessionDestination(
          response.status,
          response.ok ? await response.json() : null,
          pathname,
        );
        if (!controller.signal.aborted && destination)
          router.replace(destination);
      } catch {
        /* Offline/service failure does not mean that a session expired. */
      } finally {
        checking = false;
      }
    }
    void checkSession();
    const resume = () => {
      void checkSession();
    };
    window.addEventListener("docked-native-resume", resume);
    return () => {
      controller.abort();
      window.removeEventListener("docked-native-resume", resume);
    };
  }, [pathname, router]);
  if (!native) return null;
  return (
    <>
    {countOpens && promptFor && !enteringApp(pathname) && <NativeOpenPrompt key={promptFor}
      member={promptFor} onDone={() => {
        openCheck.current++;
        setPromptFor(current => current === promptFor ? null : current);
      }} />}
    {(!online || message) && <aside className="native-status" aria-label="App connection status">
      {!online && (
        <p role="alert">
          Offline. Current prices and private content cannot be verified.
          Reconnect before submitting.
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </aside>}
    </>
  );
}

/** Account settings surface; native capabilities are never requested on mount. */
export function NativeAppSettings() {
  const [native, setNative] = useState(false);
  const [haptics, setHaptics] = useState(false);
  useEffect(() => {
    if (!isDockedNative()) return;
    setNative(true);
    try {
      setHaptics(localStorage.getItem("docked-native-haptics") === "true");
    } catch {}
  }, []);
  if (!native) return null;
  return (
    <section
      className="native-app-settings app-panel"
      aria-labelledby="native-settings-title"
    >
      <h2 id="native-settings-title">App settings</h2>
      <p className="form-help">
        <Link href="/fantasy/social?settings=alerts">Manage reply and giveaway alerts</Link>
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={haptics}
          onChange={(e) => {
            setHaptics(e.target.checked);
            try {
              localStorage.setItem(
                "docked-native-haptics",
                String(e.target.checked),
              );
            } catch {}
          }}
        />
        Enable light confirmation haptics; reduced-motion settings take
        priority.
      </label>
    </section>
  );
}
