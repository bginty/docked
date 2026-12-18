import assert from "node:assert/strict";
import { test } from "node:test";
import { loungeBody, communityNotice } from "../../src/brand/display-community";
import { brandLabel, creditName, productName } from "../../src/brand/customer-brand";

test("old and new system pull messages use the current name without editing customer messages", () => {
  for (const body of [
    "Legendary pull! A Docked member revealed a Legendary card.",
    "Icon pull! A Docked member revealed a 1-of-1 Icon.",
  ]) {
    const expected = body.replace("Docked", productName);
    assert.equal(loungeBody(body, true), expected);
    assert.equal(loungeBody(expected, true), expected);
    assert.equal(loungeBody(body, false), body);
  }
  assert.equal(loungeBody("I joined Docked", true), "I joined Docked");
  assert.equal(loungeBody("Docked", false), "Docked");
});

test("only the known system notification is rebranded", () => {
  const old = "New company announcement from Docked";
  assert.equal(communityNotice(old, "Company announcements"), `New company announcement from ${productName}`);
  assert.equal(communityNotice(old, "Lounge mentions"), old);
  assert.equal(communityNotice("Docked", "Company announcements"), "Docked");
  assert.equal(brandLabel("Docked NFL Scoring v1"), `${productName} NFL Scoring v1`);
  assert.equal(brandLabel("Insufficient Docked Credits"), `Insufficient ${creditName}`);
});
