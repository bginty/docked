import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { loungePushCopy, nativeReplyHref } from "../../src/core/lounge-native-push";
import { tradeAlertLink } from "../../src/core/trade-alert-link";
import { memberReturnPath } from "../../src/core/member-access-recovery";
import { postBetaOwnerDestination } from "../../src/core/post-beta-owner";

const room = "aa0866cb-6e89-4ed6-a4b1-13206f9f52ec";
const message = "03d839c4-a044-494c-9ff6-e49eda527904";

test("the exact message survives login and owner MFA, with only internal trade destinations accepted", () => {
  const entry = tradeAlertLink(room, message)!;
  assert.equal(memberReturnPath(entry), entry);
  const owner = {postBetaOwner:true, customerView:false, aal:"aal1"};
  assert.equal(postBetaOwnerDestination(owner, entry), "/mfa?next=" + encodeURIComponent(entry));
  assert.equal(postBetaOwnerDestination({...owner, aal:"aal2"}, entry), entry);
  assert.equal(tradeAlertLink(room, message, "market"), "/fantasy/market?offerRoom=" + room + "&focus=" + message);
  assert.equal(tradeAlertLink(room, message, "chats"), "/fantasy/social?offerRoom=" + room + "&focus=" + message + "&view=chats");
  assert.equal(memberReturnPath("/app/open-trade?offerRoom=https://example.com"),null);
});

test("web and native trade alerts use generic copy and open the private conversation", async () => {
  const notifications: { title: string; body: string; data: { href: string } }[] = [];
  type Event = { data: { json(): unknown }; waitUntil(task: Promise<void>): void };
  const listeners = new Map<string, (event: Event) => void>();
  const context = {
    self: {
      addEventListener: (name: string, handler: (event: Event) => void) => listeners.set(name, handler),
      registration: { showNotification: (title: string, options: { body: string; data: { href: string } }) =>
        notifications.push({title, body: options.body, data: options.data}) },
    },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), context);
  // The browser supplies IndexedDB. Keep its dedupe boundary deterministic here.
  runInNewContext("const seen = new Set(); rememberPush = async id => !seen.has(id) && !!seen.add(id)", context);
  async function push(data: unknown) {
    let pending: Promise<void> | undefined;
    listeners.get("push")!({data:{json:() => data},waitUntil: task => { pending = task; }});
    await pending;
  }
  const payload = {kind:"market-chat",room,id:message,body:"PRIVATE TEST MESSAGE"};
  await push(payload);
  await push(payload);
  await push({...payload, room:"invalid"});
  assert.equal(notifications.length,1);
  assert.equal(notifications[0].title,loungePushCopy(payload.kind).title);
  assert.equal(notifications[0].body,loungePushCopy(payload.kind).body);
  assert.ok(!JSON.stringify(notifications).includes(payload.body));
  assert.equal(notifications[0].data.href,"/app/open-trade?offerRoom="+room+"&focus="+message);
  assert.equal(nativeReplyHref({...payload, message}),notifications[0].data.href);
  assert.equal(nativeReplyHref({kind:"market-offer",room}),"/app/open-trade?offerRoom="+room);
  assert.ok(!nativeReplyHref({...payload,room:"invalid"}).includes("offerRoom"));

  const direct = {kind:"lounge-direct",peer:room,message,body:"PRIVATE TEST MESSAGE"};
  await push(direct);
  await push(direct);
  await push({...direct,peer:"https://example.com"});
  assert.equal(notifications.length,2);
  const entry = "/notifications?direct="+room;
  assert.equal(notifications[1].data.href,entry);
  assert.equal(notifications[1].title,loungePushCopy(direct.kind).title);
  assert.equal(notifications[1].body,loungePushCopy(direct.kind).body);
  assert.ok(!JSON.stringify(notifications[1]).includes(direct.body));
  assert.equal(nativeReplyHref(direct),entry);
  assert.equal(nativeReplyHref({...direct,peer:"invalid"}),"/fantasy/social?view=chats");
  assert.equal(memberReturnPath(entry),entry);
  assert.equal(memberReturnPath("/notifications?direct=https://example.com"),null);
  assert.equal(postBetaOwnerDestination({postBetaOwner:true,aal:"aal1",customerView:false},entry),"/mfa?next="+encodeURIComponent(entry));
});
