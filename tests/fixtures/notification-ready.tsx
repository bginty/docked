import { createRoot } from "react-dom/client";
import type { CommunityNotifications } from "../../src/core/community-social";
import { NotificationCentre } from "../../src/components/notification-centre";

const data: CommunityNotifications = {
  status: "ready", message: "", viewer: null, unread: 1,
  items: [{
    id: "10000000-0000-4000-8000-000000000001", title: "You were mentioned in the Lounge",
    type: "reply", groupKey: "Lounge mentions", href: "/fantasy/social?room=main",
    createdAt: "2026-12-05T03:19:19Z", readAt: null
  }], preferences: {
    social: true, followedMembers: true, inApp: true, email: false, push: false,
    officialEdges: false, leaderboard: false, competitions: false, dealsMarketing: false,
  }
};
const root = createRoot(document.getElementById("fixture-root")!);
root.render(<NotificationCentre data={data} />);
