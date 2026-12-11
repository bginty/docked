import "server-only";
import { withCommunityActor, type CommunityTransaction } from "./community-social";
import { directMessageInput, directSeenInput, type ChatMember, type DirectMessage, type DirectSummary } from "@/core/direct-chats";
import { chatFaces } from "./chat-avatars";
import { loungeGuidelines } from "@/core/locker-room";

function withChat<T>(scope: string, writing: boolean, task: (tx: CommunityTransaction, viewer: string) => Promise<T>) {
  if (process.env.DOCKED_LOCKER_ROOM !== "true") throw Error("Lounge closed");
  return withCommunityActor("community_social", writing, async (tx, _who, viewer) => {
    const [actor] = await tx`select private.enter_member_lounge(${writing}) as id`;
    if (actor?.id !== viewer) throw Error("Access denied");
    return { viewer, ...await task(tx, viewer) };
  }, { scope: "lounge:direct:" + scope, limit: writing ? 12 : 40 });
}

export function findChatMembers(prefix: string) {
  return withChat("search", false, async (tx, viewer) => {
    const rows = await tx<ChatMember[]>`select p.id,p.handle from private.social_profiles p
      where starts_with(p.handle,${prefix}) and private.direct_chat_peer(p.id)
      order by p.handle limit 15`;
    const faces = await chatFaces(tx, viewer, rows.map(p => p.id));
    return { members: rows.map(p => ({ ...p, avatarUrl: faces.get(p.id)?.avatarUrl })) };
  });
}

export function directInbox(before?: string) {
  return withChat("inbox", false, async (tx, viewer) => {
    const rows = await tx<DirectSummary[]>`with latest as (
      select distinct on (peer) peer,id,body,created_at from (
        select recipient peer,id,body,created_at from private.lounge_direct_messages where sender=${viewer}
        union all
        select sender peer,id,body,created_at from private.lounge_direct_messages where recipient=${viewer}
      ) messages order by peer,created_at desc,id desc
    ) select p.id,p.handle,left(m.body,90) preview,m.id as last
      from latest m join private.social_profiles p on p.id=m.peer
      ${before ? tx`where (m.created_at,m.id)<(select created_at,id from private.lounge_direct_messages where id=${before})` : tx``}
      order by m.created_at desc,m.id desc limit 31`;
    const page = rows.slice(0,30);
    const faces = await chatFaces(tx, viewer, page.map(p => p.id));
    return { rooms: page.map(p => ({ ...p, avatarUrl: faces.get(p.id)?.avatarUrl })), next: rows.length > 30 ? rows[29].last : null };
  });
}

export function directThread(peer: string, before?: string) {
  return withChat("thread", false, async (tx, viewer) => {
    const [contact] = await tx<ChatMember[]>`select id,handle from private.social_profiles
      where id=${peer} and private.direct_chat_peer(id)`;
    if (!contact) throw Error("Chat unavailable");
    const [access] = await tx`select private.lounge_actor(true) is not null as writable,
      exists(select from private.lounge_preferences where profile_id=${viewer} and guidelines=${loungeGuidelines}) as agreed`;
    const rows = await tx<DirectMessage[]>`select id,sender=${viewer} as mine,body,created_at as sent,
      seen_at is not null as seen, case when sender=${viewer} then request_id end as "requestId"
      from private.lounge_direct_messages where ((sender=${viewer} and recipient=${peer}) or (recipient=${viewer} and sender=${peer}))
      ${before ? tx`and (created_at,id)<(select created_at,id from private.lounge_direct_messages where id=${before} and (sender=${peer} or recipient=${peer}))` : tx``}
      order by created_at desc,id desc limit 41`;
    const faces = await chatFaces(tx, viewer, [viewer, peer]);
    return { peer: { ...contact, avatarUrl: faces.get(peer)?.avatarUrl }, self: faces.get(viewer), messages: rows.slice(0,40).reverse(), next: rows.length > 40 ? rows[39].id : null,
      canSend: access.writable === true && access.agreed === true, agreed: access.agreed === true };
  });
}

export function sendDirectMessage(raw: unknown) {
  const input = directMessageInput.parse(raw);
  return withChat("send", true, async (tx, viewer) => {
    const [gate] = await tx`select private.direct_chat_peer(${input.peer}) and exists(
      select from private.lounge_preferences where profile_id=${viewer} and guidelines=${loungeGuidelines}) as allowed`;
    if (!gate?.allowed) throw Error("Chat unavailable");
    await tx`insert into private.lounge_direct_messages(sender,recipient,body,request_id)
      values(${viewer},${input.peer},${input.body},${input.request}) on conflict(sender,request_id) do nothing`;
    const [sent] = await tx`select id,recipient,body,created_at as sent from private.lounge_direct_messages where sender=${viewer} and request_id=${input.request}`;
    if (!sent || sent.recipient !== input.peer || sent.body !== input.body) throw Error("Request conflict");
    return { id: String(sent.id), sent: new Date(sent.sent).toISOString() };
  });
}

export function markDirectSeen(raw: unknown) {
  const { peer, ids } = directSeenInput.parse(raw);
  return withChat("seen", false, async tx => {
    await tx`select private.mark_lounge_direct_seen(${peer}::uuid, ${ids}::uuid[])`;
    return { ok: true };
  });
}
