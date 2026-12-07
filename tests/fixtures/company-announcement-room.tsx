import { createRoot } from "react-dom/client";
import { LoungeAnnouncements } from "../../src/components/lounge-announcements";
import { LoungeDirectory } from "../../src/components/lounge-directory";
import { OwnerAnnouncementComposer } from "../../src/components/owner-announcement-composer";
import type { CompanyAnnouncement } from "../../src/core/locker-room";

const { post } = window as Window & { post?: CompanyAnnouncement };
const query = new URLSearchParams(location.search);
const room = query.get("channel") === "announcements";
const focus = query.get("focus") ?? undefined;
const contents = post && (focus || post.body.length <= 240 ? post : { ...post, body:post.body.slice(0,240), truncated:true });
createRoot(document.getElementById("root")!).render(
  location.pathname.startsWith("/admin") ? <main className="owner-quick"><OwnerAnnouncementComposer /></main>
    : room ? <LoungeAnnouncements data={{ posts:contents ? [contents] : [], next:null, canReact:true }} focus={focus} />
    : <LoungeDirectory data={{viewer:"member",unread:[],myRooms:[],mentions:[],announcement:post ? {id:post.id,body:post.body.slice(0,160)} : null}} />,
);
