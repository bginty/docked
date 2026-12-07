import test from "node:test";
import assert from "node:assert/strict";
import {
  beginsNativeOpen,
  nativeOpenStart,
} from "../../src/core/native-app-opens";
import { observeNativeOpen } from "../../src/components/count-native-open";

function webViewStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
}

test("one open per launch or qualifying foreground transition", () => {
  const view = webViewStorage();
  assert.equal(beginsNativeOpen(view, true, 0), true);
  assert.equal(beginsNativeOpen(view, true, 100), false);
  assert.equal(beginsNativeOpen(view, false, 200), false);
  assert.equal(beginsNativeOpen(view, true, 30_199), false);
  assert.equal(beginsNativeOpen(view, false, 31_000), false);
  assert.equal(beginsNativeOpen(view, false, 32_000), false);
  assert.equal(beginsNativeOpen(view, true, 61_000), true);
  assert.equal(beginsNativeOpen(view, true, 121_000), false);
  assert.equal(beginsNativeOpen(webViewStorage(), false, 121_000), false);
  assert.equal(beginsNativeOpen(webViewStorage(), true, 121_000), true);
});

test("tracking requires an explicit valid go-live timestamp in the past", () => {
  for (const value of [
    undefined,
    "",
    "true",
    "2020-00-15T00:00:00Z",
    "2020-02-30T00:00:00Z",
    "2999-01-01T00:00:00Z",
  ])
    assert.equal(nativeOpenStart(value), null);
  assert.equal(
    nativeOpenStart("2020-01-01T01:00:00Z")?.getTime(),
    Date.UTC(2020, 0, 1, 1),
  );
});

test("foreground observation submits once after permission and stays silent offline or on privacy signals", async (t) => {
  let view = webViewStorage(),
    enabled = true,
    fail = false,
    online = true,
    privacy = false;
  const calls: string[] = [];
  const posted: string[] = [];
  const stub = (key: string, value: unknown) => {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  };
  stub("window", {
    get sessionStorage() {
      return view;
    },
  });
  stub("navigator", {
    get onLine() {
      return online;
    },
    get globalPrivacyControl() {
      return privacy;
    },
  });
  stub("fetch", async (_: string, init: RequestInit) => {
    calls.push(init.method ?? "GET");
    if (fail) throw Error("offline");
    if (init.method === "POST") posted.push(String(init.body));
    return Response.json({ enabled });
  });
  await observeNativeOpen(true);
  await observeNativeOpen(true);
  await observeNativeOpen(false);
  assert.deepEqual(calls, ["GET", "POST"]);
  const body = JSON.parse(posted[0]);
  assert.deepEqual(Object.keys(body), ["openId"]);
  assert.match(body.openId, /^[a-f\d-]{36}$/i);
  view = webViewStorage();
  enabled = false;
  await observeNativeOpen(true);
  assert.deepEqual(calls, ["GET", "POST", "GET"]);
  view = webViewStorage();
  online = false;
  await observeNativeOpen(true);
  view = webViewStorage();
  online = true;
  privacy = true;
  await observeNativeOpen(true);
  assert.equal(calls.length, 3);
  view = webViewStorage();
  privacy = false;
  fail = true;
  await observeNativeOpen(true);
  assert.equal(calls.length, 4);
});
