import { createRoot } from "react-dom/client";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { SportProvider } from "../../src/components/sport-context";
import { AppShell } from "../../src/components/app-shell";
import { OwnedCollection } from "../../src/components/owned-collection";
import { LoungeCardRooms, LoungeDirectory } from "../../src/components/lounge-directory";
import { LockerRoom } from "../../src/components/locker-room";
import { channelSchema } from "../../src/core/locker-room";
import { isCustomerSport } from "../../src/core/customer-sports";

const params = new URLSearchParams(location.search);
const sharedCard = params.get("shareCard") ?? undefined;
const requestId = params.get("shareIntent") ?? undefined;
const channel = channelSchema.safeParse(params.get("channel")).data;
const requestedSport = params.get("sport");
const cardSport = isCustomerSport(requestedSport) ? requestedSport : undefined;
const viewer = "sample-owner";
const preferences = { guidelines: "locker-room-v1", announcement: "off" as const, replies: false, rare_pulls: false, community: false };
Object.assign(window, { demoPath: location.pathname });
const screen = location.pathname === "/fantasy/cards" ? <OwnedCollection member={viewer} />
  : channel ? <LockerRoom channel={channel} cardSport={cardSport} sharedCard={sharedCard} shareMember={viewer} shareIntent={requestId}
      initial={{ viewer, preferences, warning: null, more: false, messages: [], unread: [] }} />
  : sharedCard ? <LoungeCardRooms cardId={sharedCard} sport={cardSport} member={viewer} requestId={requestId} />
  : <LoungeDirectory member={params.has("otherAccount") ? "different-owner" : viewer}
      data={{ viewer, unread: [], myRooms: [], mentions: [], announcement: null }} />;

createRoot(document.getElementById("fixture-root")!).render(
  <EnvironmentProvider value={{
    loungeAvailable: true, production: false, commercialSurface: true, publicCustomer: true,
    accountConfigured: true, registrationAvailable: false, emailAvailable: false,
    invitationAllowed: false, policyVersions: null, reason: "Isolated browser fixture",
  }}>
    <SportProvider><AppShell authenticated>{screen}</AppShell></SportProvider>
  </EnvironmentProvider>,
);
