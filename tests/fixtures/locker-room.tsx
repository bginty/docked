import { createRoot } from "react-dom/client";
import { LockerRoom } from "../../src/components/locker-room";
import { AppShell } from "../../src/components/app-shell";
import { LoungeDirectory } from "../../src/components/lounge-directory";
const room = (
  <LockerRoom
    channel="main"
    initial={{
      viewer: "fixture",
      personalNameForOfficial: new URLSearchParams(location.search).has("founder") ? "BGFC" : null,
      messages: [],
      more: false,
      unread: [],
      warning: null,
      preferences: new URLSearchParams(location.search).has("newMember") ? null : {
        guidelines: "locker-room-v1",
        announcement: "anonymous",
        replies: false,
        rare_pulls: false,
        community: false,
      },
    }}
  />,
);
const query = new URLSearchParams(location.search);
const directory = <LoungeDirectory showChats={query.get("view")==="chats"} initialPeer={query.get("peer") ?? undefined} member="fixture" tradeChats data={{ viewer: "fixture", unread: ["afl"], myRooms: ["nfl"],
  announcement: {id:"11111111-1111-4111-8111-111111111111", body:"Weekend pack news"},
  mentions:[{id:"22222222-2222-4222-8222-222222222222",channel:"nrl",body:"@fixture Great pull!"}] }} />;
const screen = query.has("directory") || query.get("view")==="chats" ? directory : room;
createRoot(document.getElementById("fixture-root")!).render(
  new URLSearchParams(location.search).has("shell") ? <AppShell authenticated>{screen}</AppShell> : screen,
);
