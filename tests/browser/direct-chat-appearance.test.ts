import { expect, test } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("a conversation groups consecutive messages with the sender’s photo or initials", async ({ page }) => {
  const script = await bundleCommunityFixture("tests/fixtures/direct-chat-appearance.tsx");
  const peer = { id: "peer", handle: "coach_lane", avatarUrl: "/api/community?view=media&id=picture&variant=avatar" };
  const self = { handle: "river_club", avatarUrl: null };
  const messages = ["How is your lineup?", "Ready for this round?", "All set!"].map((body, index) => ({
    id: String(index), mine: index === 2, body, sent: "2026-12-11T09:04:00Z",
  }));
  const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WHsAAAAASUVORK5CYII=", "base64");
  await page.route("https://chat.invalid/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' });
    if (url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: script });
    if (url.pathname === "/api/community") return route.fulfill({ contentType: "image/png", body: photo });
    if (url.searchParams.get("scope") === "direct-inbox") return route.fulfill({ json: { viewer: "member", rooms: [{ ...peer, preview: "All set!" }] } });
    if (url.searchParams.get("scope") === "direct-thread") return route.fulfill({ json: { viewer: "member", self, peer, messages, canSend: true, agreed: true } });
    return route.fulfill({ json: {} });
  });

  await page.goto("https://chat.invalid/");
  const contact = page.getByRole("button", { name: /coach_lane/ });
  await expect(contact.locator(".member-photo img")).toHaveCount(1);
  await contact.click();
  await expect(page.getByRole("link", { name: "View profile for @coach_lane" })).toHaveAttribute("href", "/profile/coach_lane");
  const transcript = page.getByRole("log", { name: "Private messages" });
  await expect(transcript.locator(".member-photo")).toHaveCount(2);
  await expect(transcript.locator(".member-photo img")).toHaveCount(1);
  await expect(transcript.locator(".member-photo").last()).toHaveText("RC");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Good luck");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  await page.getByRole("button", { name: "Back to My chats" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
