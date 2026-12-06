import assert from "node:assert/strict";
import test from "node:test";
import { discardLoungeCard, loungeCardHref, pendingLoungeCard, rememberLoungeCard } from "../../src/core/lounge-card-link";
import { memberReturnPath } from "../../src/core/member-access-recovery";

test("a card-share draft belongs to one member and expires in its tab", () => {
  const id = "bdaea10f-de87-46f7-aca6-d0cd9accc241";
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  Object.defineProperty(globalThis, "sessionStorage", { value: storage, configurable: true });
  try {
    rememberLoungeCard("owner", id, "afl");
    assert.equal(pendingLoungeCard("owner")?.id, id);
    discardLoungeCard("other-copy");
    assert.equal(pendingLoungeCard("owner")?.sport, "afl");
    assert.equal(pendingLoungeCard("other-member"), null);
    assert.equal(pendingLoungeCard("owner"), null);
    rememberLoungeCard("owner", id, "afl");
    const [key, value] = [...values][0];
    values.set(key, JSON.stringify({ ...JSON.parse(value), expires: Date.now() - 1 }));
    assert.equal(pendingLoungeCard("owner"), null);
    rememberLoungeCard("owner", id, "afl");
    discardLoungeCard(id);
    assert.equal(values.size, 0);
    const href = loungeCardHref(id, "afl", "main");
    assert.equal(memberReturnPath(href), href);
    assert.equal(new URL(href, "https://fixture.invalid").pathname, "/fantasy/social");
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
