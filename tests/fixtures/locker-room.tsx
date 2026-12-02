import { createRoot } from "react-dom/client";
import { LockerRoom } from "../../src/components/locker-room";
createRoot(document.getElementById("fixture-root")!).render(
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
