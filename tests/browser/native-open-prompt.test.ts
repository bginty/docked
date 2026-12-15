import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import path from "node:path";

// Exercise the shipped bridge, permission request and dialog. Only the device
// plugins, Next navigation and HTTP transport are replaced by local fixtures.
let script: string;
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
      import {NativeBridge} from './src/components/native-bridge';
      window.Capacitor={isNativePlatform:()=>true};
      createRoot(document.getElementById('root')).render(<NativeBridge countOpens/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    platform: "browser",
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_CUSTOMER_BRAND": '"dynasty-deck"',
      "process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW": '"false"',
      "process.env.NEXT_PUBLIC_DYNASTY_SUPPORT": '"true"',
    },
    plugins: [
      {
        name: "device-fixture",
        setup(b) {
          b.onResolve({ filter: /^\.\/native-lounge-alerts$/ }, () => ({
            path: "unrelated-push",
            namespace: "fixture",
          }));
          b.onResolve({ filter: /^next\/link$/ }, () => ({
            path: path.resolve("tests/fixtures/community-framework-shim.tsx"),
          }));
          b.onResolve(
            {
              filter:
                /^(?:@capacitor\/(?:app|core|network|splash-screen|browser|push-notifications)|next\/navigation)$/,
            },
            (a) => ({ path: a.path, namespace: "fixture" }),
          );
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
            contents: (
              {
                "@capacitor/app": `export const App={addListener:async(name,fn)=>{if(name==="appStateChange")window.changeActive=fn;return {remove:async()=>{}}},getState:async()=>({isActive:true}),getLaunchUrl:async()=>null};`,
                "@capacitor/core": `export const Capacitor={getPlatform:()=>"android",isPluginAvailable:()=>false};`,
                "@capacitor/browser": `export const Browser={};`,
                "@capacitor/push-notifications": `export const PushNotifications={};`,
                "unrelated-push": `export function refreshNativeLoungeDevice(){}`,
                "@capacitor/network": `export const Network={addListener:async()=>({remove:async()=>{}}),getStatus:async()=>({connected:true})};`,
                "@capacitor/splash-screen": `export const SplashScreen={hide:async()=>{}};`,
                "next/navigation": `import {useSyncExternalStore} from "react"; const router={refresh(){},replace(){},push(){},back(){}};
          const sub=fn=>{addEventListener("popstate",fn);return ()=>removeEventListener("popstate",fn)};
          export const usePathname=()=>useSyncExternalStore(sub,()=>location.pathname);
          export const useRouter=()=>router;`,
              } as Record<string, string>
            )[a.path],
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  script = result.outputFiles[0].text;
});

test("native foreground and navigation revalidate the session, refreshing purchase data alone does not", async ({ page }) => {
  let sessions = 0;
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/app-session") {
      sessions++;
      return route.fulfill({ json: { authenticated: true } });
    }
    if (path.startsWith("/api/")) return route.fulfill({ json: { enabled: false } });
    return route.fulfill({ contentType: "text/html", body: '<main id="root"></main>' });
  });
  await page.goto("https://docked.test/fantasy/play");
  await page.addScriptTag({ content: script });
  await expect.poll(() => sessions).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("docked-app-resume")));
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(sessions).toBe(1);
  await page.evaluate(() => (window as unknown as { changeActive: (value: { isActive: boolean }) => void }).changeActive({ isActive: true }));
  await expect.poll(() => sessions).toBe(2);
  await page.evaluate(() => {
    history.pushState({}, "", "/fantasy/cards");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect.poll(() => sessions).toBe(3);
});

for (const allow of [false, true]) {
  test(`${allow ? "Allow" : "No thanks"} persists across app opens and keeps account settings authoritative`, async ({
    page,
    context,
  }) => {
    let choice: boolean | null = null,
      opens = 0,
      writes = 0,
      checks = 0,
      failOnce = true;
    const member = "22222222-2222-4222-8222-222222222222";
    await context.route("**/*", async (route) => {
      const req = route.request(),
        pathname = new URL(req.url()).pathname;
      if (pathname === "/fixture.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: script,
        });
      if (pathname === "/api/app-session")
        return route.fulfill({ json: { authenticated: true } });
      if (pathname === "/api/analytics/native-opens") {
        if (req.method() === "GET") {
          checks++;
          return route.fulfill({
            json:
              choice === null
                ? { enabled: false, promptFor: member }
                : { enabled: choice },
          });
        }
        if (req.method() === "PUT") {
          if (failOnce) {
            failOnce = false;
            return route.fulfill({ status: 503 });
          }
          const answer = req.postDataJSON();
          expect(answer.member).toBe(member);
          expect(answer.enabled).toBe(allow);
          expect(Boolean(answer.openId)).toBe(allow);
          if (allow)
            expect(answer.openId).toMatch(
              /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
            );
          choice = allow;
          writes++;
          if (allow) opens++;
        } else if (req.method() === "POST" && choice) opens++;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        contentType: "text/html",
        body: '<main id="root"></main><script src="/fixture.js"></script>',
      });
    });
    if (allow)
      await context.addInitScript(() => {
        Object.defineProperty(crypto, "randomUUID", { value: undefined });
        Object.defineProperty(AbortSignal, "timeout", { value: undefined });
      });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("https://docked.test/app/login");
    await page.waitForFunction(
      () =>
        typeof (window as Window & { changeActive?: unknown }).changeActive ===
        "function",
    );
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(() => {
      history.pushState({}, "", "/fantasy/play");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    const dialog = page.getByRole("dialog", {
      name: "Share anonymous app-open counts?",
    });
    await expect(dialog).toBeVisible();
    expect(opens).toBe(0);
    const button = dialog.getByRole("button", {
      name: allow ? "Allow" : "No thanks",
      exact: true,
    });
    await button.click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(choice).toBeNull();
    await button.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toBe(1);
    expect(opens).toBe(allow ? 1 : 0);
    const next = await context.newPage();
    await next.goto("https://docked.test/fantasy/play");
    await expect.poll(() => checks).toBe(2);
    await expect(next.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => opens).toBe(allow ? 2 : 0);
    choice = false; // Opt-out through settings on another device.
    const last = await context.newPage();
    await last.goto("https://docked.test/fantasy/cards");
    await expect.poll(() => checks).toBe(3);
    await expect(last.getByRole("dialog")).toHaveCount(0);
    expect(writes).toBe(1);
    expect(opens).toBe(allow ? 2 : 0);
  });
}
