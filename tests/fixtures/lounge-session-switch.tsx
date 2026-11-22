import { createRoot } from "react-dom/client";
import { LockerRoom } from "../../src/components/locker-room";
import type { LoungeChannel } from "../../src/core/locker-room";
const root = createRoot(document.getElementById("fixture-root")!);
function show(channel: LoungeChannel, viewer: string) {
  root.render(
    <LockerRoom
      key={viewer + ":" + channel}
      channel={channel}
      initial={{
        viewer,
        messages: [],
        more: false,
        unread: [],
        warning: null,
        preferences: {
          guidelines: "locker-room-v1",
          announcement: "anonymous",
          replies: false,
          rare_pulls: false,
          community: false,
        },
      }}
    />,
  );
}
Object.assign(window, { showLounge: show });
show("main", "member-a");
