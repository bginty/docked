import assert from "node:assert/strict";
import test from "node:test";
import { chooseLoungeForDraft, discardLoungeCard, loungeCardHref, pendingLoungeCard, rememberLoungeCard } from "../../src/core/lounge-card-link";
import { memberReturnPath } from "../../src/core/member-access-recovery";

const copy = "bdaea10f-de87-46f7-aca6-d0cd9accc241";
const request = "2d03b713-6e6c-476e-a211-38839ac8fbc7";
const next = "82cc5c24-f22a-48e6-a9ac-325a58632824";

class TestStorage {
  values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test("an owned-card draft survives a new tab, expires without renewal, and never crosses members", t => {
  const local = new TestStorage();
  const tab = new TestStorage();
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: local, sessionStorage: tab } });
  t.after(() => { if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else Reflect.deleteProperty(globalThis, "window"); });
  const now = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now });

  rememberLoungeCard("owner", copy, "afl", request);
  const first = pendingLoungeCard("owner")!;
  assert.deepEqual(first, { member: "owner", id: copy, requestId: request, sport: "afl", expires: now + 600000 });
  const raw = JSON.parse([...local.values.values()][0]);
  assert.deepEqual(Object.keys(raw).sort(), ["expires", "id", "member", "sport"]);
  tab.values.clear();
  chooseLoungeForDraft("owner", request, "main");
  chooseLoungeForDraft("owner", request, "nrl");
  assert.equal(pendingLoungeCard("owner")?.channel, "main");
  assert.equal(pendingLoungeCard("owner")?.requestId, request);
  const href = loungeCardHref(copy, "afl", "main", request);
  assert.equal(memberReturnPath(href), href);
  t.mock.timers.tick(599999);
  rememberLoungeCard("owner", copy, "afl", request);
  assert.equal(pendingLoungeCard("owner")?.expires, first.expires);
  t.mock.timers.tick(1);
  assert.equal(pendingLoungeCard("owner"), null);
  assert.equal(local.length, 0);

  rememberLoungeCard("owner", copy, "afl", request);
  assert.equal(pendingLoungeCard("another"), null);
  assert.equal(pendingLoungeCard("owner"), null);
  rememberLoungeCard("owner", copy, "afl", request);
  rememberLoungeCard("owner", copy, "afl", next);
  discardLoungeCard("owner", request);
  chooseLoungeForDraft("owner", request, "afl");
  assert.equal(pendingLoungeCard("owner")?.requestId, next);
  discardLoungeCard("owner", next);
  assert.equal(local.length, 0);

  tab.setItem("docked:lounge:share-draft:v1", JSON.stringify({ member: "owner", id: copy, sport: "afl", expires: Date.now() + 30000 }));
  assert.equal(pendingLoungeCard("owner")?.id, copy);
  assert.equal(tab.length, 0);
  assert.equal(local.length, 1);
  const key = local.key(0)!;
  local.setItem(key, "{");
  assert.equal(pendingLoungeCard("owner"), null);
  assert.equal(local.length, 0);
});

test("a blocked storage context still has a working explicit share link", () => {
  const href = loungeCardHref(copy, "afl", "main", request);
  assert.equal(memberReturnPath(href), href);
  assert.doesNotThrow(() => rememberLoungeCard("owner", copy, "afl", request));
  assert.equal(pendingLoungeCard("owner"), null);
  assert.doesNotThrow(() => discardLoungeCard("owner", request));
});
