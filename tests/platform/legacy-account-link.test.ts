import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyAccountLink } from "../../src/core/legacy-account-link";
import { expiredSessionReturnPath } from "../../src/core/member-access-recovery";
import { nativeAppRoute } from "../../src/core/native-navigation";
import { friendPackVersion } from "../../src/core/referral-rewards";

const resolve = (section: string, query: string) =>
  legacyAccountLink(section, new URLSearchParams(query));

test("web and same-origin app join links retain the sponsor, sport and campaign", () => {
  const query = "ref=DEMO-2026&sport=nrl&campaign=" + friendPackVersion + "&utm_source=club";
  for (const link of [resolve("join", query), nativeAppRoute("/join", "?" + query)]) {
    assert.equal(link, "/app/signup?" + query);
  }
  assert.equal(resolve("join", "ref=TEST-2025&utm_campaign=Open+Day&email=private&next=/admin"),
    "/app/signup?ref=TEST-2025&utm_campaign=Open+Day");
  assert.equal(resolve("join", "ref=A&ref=B&sport=hidden&token=private"), "/app/signup");
  assert.equal(resolve("join", "ref=A&campaign=x&campaign=y"), "/app/signup?ref=A&campaign=invalid");
  assert.equal(resolve("recover", "invite=test"), null);
});

test("a single invitation takes priority and an invalid invitation cannot switch sponsor", () => {
  const token = "a".repeat(64);
  assert.equal(resolve("join", "invite=" + token + "&ref=OTHER-2026"), "/app/signup?invite=" + token);
  assert.equal(resolve("join", "invite=bad&ref=OTHER-2026"), "/app/signup?invite=invalid");
  assert.equal(resolve("join", "invite=" + token + "&invite=" + token), "/app/signup?invite=invalid");
});

test("legacy login only resumes a validated internal page", () => {
  const next = "/fantasy/cards?tab=packs&sport=nfl#packs";
  assert.equal(resolve("login", "next=" + encodeURIComponent(next)), "/app/login?next=" + encodeURIComponent(next));
  for (const value of ["//example.invalid", "https://example.invalid/", "/api/auth", "/fantasy/../cards"]) {
    assert.equal(resolve("login", "next=" + encodeURIComponent(value)), "/app/login");
  }
  assert.equal(resolve("login", "next=/fantasy/play&next=/fantasy/social"), "/app/login");
  assert.equal(nativeAppRoute("/login", "?next=/admin"), "/app/login");
});

test("expired sessions keep the chosen pack shelf and existing trade routing", () => {
  const resume = (path: string, query: string) => expiredSessionReturnPath(path, new URLSearchParams(query));
  assert.equal(resume("/fantasy/cards", "tab=packs&packs=mine&sport=afl&token=discard"),
    "/fantasy/cards?tab=packs&sport=afl&packs=mine");
  assert.equal(resume("/fantasy/cards", "tab=packs&packs=other&sport=hidden"), "/fantasy/cards?tab=packs");
  assert.equal(resume("/fantasy/cards", "sport=afl&token=discard"), "/fantasy/cards?sport=afl");
  assert.equal(resume("/fantasy/cards", "sport=hidden&token=discard"), "/fantasy/cards");
  assert.equal(resume("/app/login", "next=%2Ffantasy%2Fplay"), "/fantasy/play");
  const room = "10000000-0000-4000-8000-000000000001";
  assert.equal(resume("/app/open-trade", "offerRoom=" + room + "&extra=skip"), "/app/open-trade?offerRoom=" + room);
  assert.equal(resume("/app/open-trade", "offerRoom=unknown"), null);
});
