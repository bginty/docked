import { createRoot } from "react-dom/client";
import { LockerRoom } from "../../src/components/locker-room";
import { AppShell } from "../../src/components/app-shell";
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
createRoot(document.getElementById("fixture-root")!).render(
  new URLSearchParams(location.search).has("shell") ? <AppShell authenticated>{room}</AppShell> : room,
);
