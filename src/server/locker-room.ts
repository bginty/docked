import "server-only";
import { productName, productUpper } from "@/brand/customer-brand";
import { loungeBody } from "@/brand/display-community";
import { dockedChatProfile as officialProfileId } from "@/core/chat-avatar";
import { chatFaces } from "./chat-avatars";
import { z } from "zod";
import { cache } from "react";
import { isCustomerSport } from "@/core/customer-sports";
import { db } from "./db";
import { requireIdentity } from "./auth";
import { withCommunityActor, setCommunityClaims } from "./community-social";
import { snapshotSocialCards, socialInventory } from "./social-card-projection";
import {
  channels,
  emojis,
  emojiInput,
  loungeGuidelines,
  messageInput,
  type CompanyAnnouncement,
  type LoungeChannel,
  type OnlineMember,
  type LoungePresence,
  type LoungeMessage,
  type LoungePreferences,
} from "@/core/locker-room";
import type { TransactionSql } from "postgres";

function rateBudget(
  key: "DOCKED_LOUNGE_POSTS_PER_MINUTE" | "DOCKED_LOUNGE_REACTIONS_PER_MINUTE",
  maximum: number,
) {
  const raw = process.env[key];
  if (raw === undefined) return maximum;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > maximum)
    throw Error("Invalid Lounge rate budget");
  return n;
}
function checkFlag() {
  if (process.env.DOCKED_LOCKER_ROOM !== "true") throw Error("Lounge closed");
}
async function authorizePersona(tx: TransactionSql, asDocked: boolean) {
  if (asDocked) {
    const [actor] = await tx`select private.can_speak_as_docked() allowed`;
    if (!actor.allowed) throw Error("Docked identity unavailable");
  }
}
async function admit(tx: TransactionSql, profile: string, posting: boolean) {
  const [row] = await tx`select private.enter_member_lounge(${posting}) as id`;
  if (row?.id !== profile) throw Error("Access denied");
}
export const canEnterLounge = cache(async function canEnterLounge() {
  if (process.env.DOCKED_LOCKER_ROOM !== "true") return false;
  try {
    const who = await requireIdentity();
    return await db().begin(async (tx) => {
      await setCommunityClaims(tx, who);
      const [r] =
        await tx`select private.enter_member_lounge(false) is not null allowed`;
      return r.allowed === true;
    });
  } catch {
    return false;
  }
});
async function readUnread(tx: TransactionSql, profile: string) {
  const changes =
    await tx`select ch.channel from unnest(array['main','nfl','afl','nrl']) ch(channel)
     left join private.lounge_reads r on r.profile_id=${profile} and r.channel=ch.channel
     where exists(select 1 from private.lounge_messages m where m.channel=ch.channel and m.author_id<>${profile}
      and not (m.important and not m.giveaway)
      and (r.profile_id is null or (m.created_at,m.id)>(r.seen_at,r.seen_id)))`;
  return changes.map((x) => String(x.channel));
}
export async function loungeUnread() {
  checkFlag();
  return withCommunityActor(
    "community_social",
    false,
    async (tx, _who, profile) => {
      await admit(tx, profile, false);
      return { viewer: profile, unread: await readUnread(tx, profile) };
    },
  );
}
export async function loungeDirectory() {
  checkFlag();
  return withCommunityActor("community_social", false, async (tx, _who, profile) => {
    await admit(tx, profile, false);
    const [announcement] = await tx<{ id: string; body: string }[]>`
      select id,left(body,160) as body from private.lounge_messages where important and not giveaway and removed_at is null and channel='main'
      order by created_at desc,id desc limit 1`;
    const mentions = await tx<{ id: string; channel: LoungeChannel; body: string }[]>`
      select m.id,m.channel,m.body from private.social_notifications n
      join private.lounge_messages m on m.id=n.lounge_message_id
      where n.recipient_id=${profile} and n.group_key='Lounge mentions' and n.expires_at>now()
      order by n.created_at desc,n.id desc limit 30`;
    return { viewer: profile, unread: await readUnread(tx, profile), announcement: announcement ?? null,
      mentions };
  });
}

export async function loungeCompanyPosts(focus?: string, before?: string) {
  checkFlag();
  return withCommunityActor("community_social", false, async (tx, _who, profile) => {
    await admit(tx, profile, false);
    const rows = await tx<CompanyAnnouncement[]>`
      with page as materialized (
        select id,body,created_at from private.lounge_messages m
        where important and not giveaway and removed_at is null
        ${focus ? tx`and id=${focus}::uuid` : before ? tx`and (created_at,id)<(
          select created_at,id from private.lounge_messages where id=${before}::uuid and important and not giveaway and removed_at is null)` : tx``}
        order by created_at desc,id desc limit 11
      )
      select m.id,m.created_at as created,
        ${focus ? tx`coalesce(b.body,m.body)` : tx`m.body`} as body,
        ${focus ? tx`false` : tx`coalesce(octet_length(b.body)>octet_length(m.body),false)`} as truncated,
        coalesce((select jsonb_agg(jsonb_build_object('emoji',r.emoji,'total',r.total,'mine',r.mine) order by r.emoji)
          from (select emoji,count(*) total,bool_or(profile_id=${profile} and not as_docked) mine
          from private.lounge_reactions where message_id=m.id group by emoji) r),'[]'::jsonb) as reactions
      from page m left join private.lounge_company_bodies b on b.message_id=m.id
      order by m.created_at desc,m.id desc`;
    const [member] = await tx`select exists(select from private.lounge_preferences where profile_id=${profile}
      and guidelines=${loungeGuidelines}) as consent`;
    return { posts: rows.slice(0,10).map(row => ({ ...row, created: new Date(row.created).toISOString() })),
      next: rows.length > 10 ? rows[9].id : null, canReact: member.consent === true };
  });
}

export async function visitLounge(channel: LoungeChannel | null): Promise<LoungePresence> {
  checkFlag();
  return withCommunityActor("community_social", false, async (tx, _who, profile) => {
    await admit(tx, profile, false);
    await tx`insert into private.lounge_presence as existing(profile_id,channel) values (${profile},${channel})
      on conflict(profile_id) do update set channel=excluded.channel,seen_at=now()
      where existing.channel is distinct from excluded.channel or existing.seen_at < now()-interval '20 seconds'`;
    const rows = await tx<(OnlineMember & { total: number; id: string })[]>`
      select id,name,handle,room,total,"chatPeer" from (
        select p.id,case when p.is_official then ${productName}::text else p.display_name end as name,p.handle,l.channel as room,
          case when p.id<>${profile} and not p.is_official and p.status='active' then p.id end as "chatPeer",
          count(*) over(partition by l.channel)::int total,
          row_number() over(partition by l.channel order by l.seen_at desc,p.id) as seq
        from private.lounge_presence l join private.social_profiles p on p.id=l.profile_id
        where l.seen_at > now()-interval '90 seconds'
      ) visible where seq <= 50 order by room nulls last,seq`;
    const counts = { main: 0, nfl: 0, afl: 0, nrl: 0, lobby: 0 };
    const faces = await chatFaces(tx, profile, rows.map(r => r.id));
    const members = rows.map(({ total, id, ...member }) => {
      counts[member.room ?? "lobby"] = total;
      return { ...member, avatarUrl: faces.get(id)?.avatarUrl };
    });
    return { viewer: profile, members, counts };
  }, { scope: "lounge:presence", limit: 24 });
}
export async function loungeReactors(message: string, emoji: (typeof emojis)[number], after?: string) {
  checkFlag();
  return withCommunityActor("community_social", false, async (tx, _who, profile) => {
    await admit(tx, profile, false);
    // The existing Lounge policies scope both the message and its reactions to this viewer.
    const rows = await tx<{ id: string; name: string }[]>`
      select public_actor.id, case when r.as_docked or p.is_official then ${productName}::text else p.display_name end as name
      from private.lounge_reactions r join private.social_profiles p on p.id=r.profile_id
      cross join lateral (select case when r.as_docked then ${officialProfileId}::uuid else p.id end as id) public_actor
      where r.message_id=${message}::uuid and r.emoji=${emoji}
        ${after ? tx`and public_actor.id>${after}::uuid` : tx``}
      order by public_actor.id limit 51`;
    const page = rows.slice(0, 50);
    return { names: page.map(row => row.name), next: rows.length > 50 ? page[49].id : null };
  });
}
export async function loungeHistory(
  channel: LoungeChannel,
  before?: { created: string; id: string },
  focus?: string,
) {
  checkFlag();
  return withCommunityActor(
    "community_social",
    false,
    async (tx, _who, profile) => {
      await admit(tx, profile, false);
      let anchor: { created: string; id: string } | undefined = before;
      if (focus) {
        const [found] =
          await tx`select to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') created,id from private.lounge_messages where id=${focus} and channel=${channel}`;
        if (found) anchor = { created: found.created, id: found.id };
      }
      if (channel === "main" && !anchor)
        await tx`select private.deliver_lounge_pulls()`;
      const [preferences] = await tx<
        LoungePreferences[]
      >`select guidelines, announcement, replies, rare_pulls, community, company_alerts,
          giveaway_opt_in_at is not null as giveaways from private.lounge_preferences where profile_id=${profile}`;
      const rows = await tx<LoungeMessage[]>`
      select m.id,m.channel,m.announcement,m.important,
        case when not m.important and not m.announcement and not m.as_docked and not p.is_official then p.handle end as handle,
        case when m.as_docked or p.is_official then ${productName}::text when m.announcement and (not m.identify_sharer or private.lounge_pull_visibility(m.author_id) is distinct from 'named') then ${productUpper}::text else p.display_name end as "displayName",
        case when m.as_docked or (m.announcement and (not m.identify_sharer or private.lounge_pull_visibility(m.author_id) is distinct from 'named')) then ${officialProfileId}::uuid else p.id end as "profileId",
        (m.as_docked and m.author_id=${profile}) as "ownOfficialPost",
        to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created, m.body,m.card,parent.id as "replyTo",
        coalesce((select jsonb_agg(jsonb_build_object('emoji',r.emoji,'total',r.total,'mine',r.mine,'mineAsDocked',r.mine_as_docked) order by r.emoji)
          from (select emoji,count(*) total,bool_or(profile_id=${profile}) mine,
            bool_or(profile_id=${profile} and as_docked) mine_as_docked from private.lounge_reactions
            where message_id=m.id group by emoji) r),'[]'::jsonb) as reactions
      from private.lounge_messages m join private.social_profiles p on p.id=m.author_id
      left join private.lounge_messages parent on parent.id=m.reply_to
      where m.channel=${channel} and not (m.important and not m.giveaway)
        ${anchor ? (focus ? tx`and (m.created_at,m.id)<=(${anchor.created}::timestamptz,${anchor.id}::uuid)` : tx`and (m.created_at,m.id)<(${anchor.created}::timestamptz,${anchor.id}::uuid)`) : tx``}
      order by m.created_at desc,m.id desc limit 41`;
      const page = rows.slice(0,40).reverse();
      const faces = await chatFaces(tx, profile, page.filter(m => !m.important && m.profileId !== officialProfileId).map(m => m.profileId));
      const [notice] = await tx`select private.lounge_warning() warning, case when private.can_speak_as_docked()
        then (select display_name from private.social_profiles where id=${profile}) end as personal_name`;
      return {
        viewer: profile,
        personalNameForOfficial: notice.personal_name as string | null,
        unread: await readUnread(tx, profile),
        warning: notice.warning as string | null,
        messages: page.map(m => ({
          ...m,
          body: loungeBody(m.body, m.announcement),
          avatarUrl: m.important ? null : faces.get(m.profileId)?.avatarUrl,
        })),
        more: rows.length > 40,
        preferences: preferences ?? null,
      };
    },
  );
}
export const loungePreferencesInput = z.strictObject({
  guidelines: z.literal(loungeGuidelines),
  announcement: z.enum(["anonymous", "off", "named"]),
  replies: z.boolean(),
  rarePulls: z.boolean(),
  community: z.boolean(),
  companyAlerts: z.boolean().optional(),
  giveaways: z.boolean().optional(),
});
export async function saveLoungePreferences(input: unknown) {
  checkFlag();
  const p = loungePreferencesInput.parse(input);
  return withCommunityActor(
    "community_social",
    false,
    async (tx, _who, id) => {
      await admit(tx, id, false);
      await tx`insert into private.lounge_preferences (profile_id,guidelines,announcement,replies,rare_pulls,community)
      values (${id},${p.guidelines},${p.announcement},${p.replies},${p.rarePulls},${p.community})
      on conflict(profile_id) do update set guidelines=excluded.guidelines,announcement=excluded.announcement,
      replies=excluded.replies,rare_pulls=excluded.rare_pulls,community=excluded.community`;
      if (p.companyAlerts !== undefined)
        await tx`update private.lounge_preferences set company_alerts=${p.companyAlerts} where profile_id=${id}`;
      if (p.giveaways !== undefined) {
        await tx`update private.lounge_preferences
          set giveaway_opt_in_at=case when ${p.giveaways} then coalesce(giveaway_opt_in_at,now()) end
          where profile_id=${id}`;
      }
    },
    { scope: "lounge:preferences", limit: 12 },
  );
}
export async function loungeCardDraftStatus(cardId: string, requestId?: string) {
  checkFlag();
  return withCommunityActor("community_social", false, async (tx, who, profile) => {
    await admit(tx, profile, false);
    if (requestId) {
      const [sent] = await tx`select 1 from private.lounge_messages where author_id=${profile} and request_id=${requestId}`;
      if (sent) return { member: who.user.id, sport: null };
    }
    const card = (await socialInventory(tx, who.user.id)).find(copy => copy.id === cardId);
    return { member: who.user.id, sport: card && isCustomerSport(card.sport) ? card.sport : null };
  }, { scope: "lounge:card-draft", limit: 60 });
}

export async function sendLoungeMessage(input: unknown) {
  checkFlag();
  const p = messageInput.parse(input);
  return withCommunityActor(
    "community_social",
    true,
    async (tx, who, id) => {
      await admit(tx, id, true);
      await authorizePersona(tx, p.asDocked);
      if (p.expectedCardOwner && p.expectedCardOwner !== who.user.id) throw Error("Access denied");
      const [old] =
        await tx`select id,channel,body,as_docked,reply_to,card->>'id' as card_id from private.lounge_messages where author_id=${id} and request_id=${p.requestId}`;
      if (old) {
        if (
          old.channel !== p.channel ||
          old.body !== p.body ||
          old.as_docked !== p.asDocked ||
          old.reply_to !== p.replyTo ||
          old.card_id !== p.cardId
        )
          throw Error("Request conflict");
        return old.id as string;
      }
      if (
        p.replyTo &&
        !(
          await tx`select 1 from private.lounge_messages where channel=${p.channel} and id=${p.replyTo} and not (important and not giveaway)`
        ).length
      )
        throw Error("Message unavailable");
      if (
        p.body &&
        (
          await tx`select 1 from private.lounge_messages where author_id=${id} and lower(body)=lower(${p.body}) and created_at>now()-interval '2 minutes' limit 1`
        ).length
      )
        throw Error("Repeated message");
      const card = p.cardId
        ? (await snapshotSocialCards(tx, who.user.id, [p.cardId]))[0]
        : null;
      if (
        card &&
        (!(card.sport in channels) ||
          (p.channel !== "main" && p.channel !== card.sport))
      )
        throw Error("Card unavailable in this channel");
      const [row] =
        await tx`insert into private.lounge_messages(channel,author_id,request_id,body,card,reply_to,as_docked)
      values(${p.channel},${id},${p.requestId},${p.body},${card ? tx.json(JSON.parse(JSON.stringify(card))) : null},${p.replyTo},${p.asDocked}) returning id`;
      return row.id as string;
    },
    {
      scope: "lounge:send",
      limit: rateBudget("DOCKED_LOUNGE_POSTS_PER_MINUTE", 12),
    },
    Boolean(p.cardId),
  );
}
export async function reactInLounge(input: unknown) {
  checkFlag();
  const r = emojiInput.parse(input);
  return withCommunityActor(
    "community_social",
    true,
    async (tx, _who, id) => {
      await admit(tx, id, true);
      await authorizePersona(tx, r.asDocked);
      // Moving a reaction changes its public name while keeping one vote per member.
      await tx`select pg_advisory_xact_lock(hashtextextended(${[r.messageId, id, r.emoji].join("/")}, 0))`;
      await tx`delete from private.lounge_reactions where message_id=${r.messageId} and profile_id=${id}
        and emoji=${r.emoji} and as_docked=${r.selected ? !r.asDocked : r.asDocked}`;
      if (r.selected)
        await tx`insert into private.lounge_reactions(message_id,profile_id,emoji,as_docked)
          values(${r.messageId},${id},${r.emoji},${r.asDocked}) on conflict do nothing`;
    },
    {
      scope: "lounge:react",
      limit: rateBudget("DOCKED_LOUNGE_REACTIONS_PER_MINUTE", 40),
    },
  );
}
export async function recordRareReveal(input: unknown) {
  checkFlag();
  const p = z.strictObject({ pack: z.uuid(), card: z.uuid() }).parse(input);
  return withCommunityActor(
    "community_social",
    false,
    async (tx, who, id) => {
      await admit(tx, id, false);
      const [card] = await snapshotSocialCards(tx, who.user.id, [p.card]);
      if (!card || !["ICON", "LEGENDARY"].includes(card.tier)) return;
      await tx`select private.record_lounge_reveal(${p.pack},${p.card},${tx.json(JSON.parse(JSON.stringify(card)))})`;
    },
    { scope: "lounge:reveal", limit: 15 },
    true,
  );
}
export async function loungeSafety(input: unknown) {
  checkFlag();
  const p = z
    .strictObject({
      message: z.uuid(),
      action: z.enum(["report-message", "report-member", "block"]),
      reason: z.enum(["spam", "scam", "harassment", "privacy", "other"]),
    })
    .parse(input);
  return withCommunityActor(
    "community_social",
    false,
    async (tx, _who, id) => {
      await admit(tx, id, false);
      const [msg] =
        await tx`select author_id,as_docked,announcement,(identify_sharer and private.lounge_pull_visibility(author_id)='named') identify_sharer from private.lounge_messages where id=${p.message}`;
      if (!msg || msg.author_id === id) throw Error("Message unavailable");
      if (p.action === "block") {
        if (msg.as_docked || (msg.announcement && !msg.identify_sharer))
          throw Error("Message unavailable");
        await tx`insert into private.social_blocks(actor_id,target_id) values(${id},${msg.author_id}) on conflict do nothing`;
      } else
        await tx`insert into private.lounge_reports(reporter,message,target,reason) values(${id},${p.message},${p.action === "report-member" ? "member" : "message"},${p.reason}) on conflict do nothing`;
    },
    { scope: "lounge:safety", limit: 12 },
  );
}
export async function markLoungeRead(input: unknown) {
  checkFlag();
  const q = z.strictObject({ id: z.uuid() }).parse(input);
  return withCommunityActor(
    "community_social",
    false,
    async (tx, _who, id) => {
      await admit(tx, id, false);
      await tx`insert into private.lounge_reads(profile_id,channel,seen_at,seen_id)
  select ${id},m.channel,m.created_at,m.id from private.lounge_messages m where m.id=${q.id}
  on conflict(profile_id,channel) do update set seen_at=excluded.seen_at,seen_id=excluded.seen_id
  where (lounge_reads.seen_at,lounge_reads.seen_id)<(excluded.seen_at,excluded.seen_id)`;
    },
    { scope: "lounge:read", limit: 60 },
  );
}
