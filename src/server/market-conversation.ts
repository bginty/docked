import type { Sql } from "postgres";
import {
  assertCommercialApproval,
  type BillingEnvironment,
} from "../core/commercial-billing";
import {
  priceSuggestionText,
  type ConversationInput,
  type ConversationView,
  type MarketConversation,
  type MarketMessage,
} from "../core/market-conversation";
import { eligibleMarketPack } from "./market-funding";

export class ConversationUnavailable extends Error {}
type Versions = { terms: string; privacy: string };
export async function readConversations(
  tx: Sql,
  member: string,
  versions: Versions,
  room?: string,
  before?: string,
  focus?: string,
  parties?: Map<string, string>,
): Promise<ConversationView> {
  const page = await tx<
    (MarketConversation & { party: string })[]
  >`select c.id,c.listing,d.snapshot->>'name' name,k.serial::int serial,
    d.sport,case when c.seller=${member} then c.buyer else c.seller end as party,
    c.seller=${member} selling,commercial_billing.market_correspondent(c.id) as "otherName",
    l.price::int asking,l.revision,l.state='OPEN' as open,coalesce(last.created_at,c.created_at) updated,
    last.kind as "lastKind",last.author=${member} as "lastMine",coalesce(last.price,last.suggested_price)::int as "lastPrice",
    case when last.kind='message' and last.suggested_price is null then left(last.body,90) end as preview
    from commercial_billing.market_conversations c join commercial_billing.listings l on l.id=c.listing
    join commercial_billing.cards k on k.id=l.card join commercial_billing.definitions d on d.id=k.definition
    left join lateral (select created_at,kind,author,price,suggested_price,body from commercial_billing.market_messages where room=c.id order by created_at desc,id desc limit 1) last on true
    where (${room ?? null}::uuid is null or c.id=${room ?? null}::uuid)
    and (c.buyer=${member} or c.seller=${member})
    and commercial_billing.market_party_allowed(${member}::uuid,case when c.seller=${member} then c.buyer else c.seller end,${versions.terms},${versions.privacy})
    order by updated desc,c.id limit 101`;
  const rooms = page.slice(0, 100).map(({ party, ...entry }) => {
    parties?.set(entry.id, party);
    return entry;
  });
  if (!room)
    return {
      rooms,
      messages: [],
      more: page.length > 100,
    };
  if (!rooms.length)
    throw new ConversationUnavailable("Conversation unavailable.");
  const readPage = (anchor?: string) => tx<
    MarketMessage[]
  >`select m.id,m.author=${member} mine,m.kind,m.body,m.price,m.suggested_price as "suggestedPrice",m.created_at sent,
    m.kind='price' and l.state='OPEN' and m.revision=l.revision and m.asking=l.price
    and m.created_at>now()-interval '24 hours'
    and not exists(select 1 from commercial_billing.market_messages n where n.room=m.room and n.kind in('price','withdraw')
      and (n.created_at,n.id)>(m.created_at,m.id)) active
    from commercial_billing.market_messages m join commercial_billing.market_conversations c on c.id=m.room
    join commercial_billing.listings l on l.id=c.listing where m.room=${room}
    and (${before ?? null}::uuid is null or (m.created_at,m.id)<(select b.created_at,b.id from commercial_billing.market_messages b where b.room=m.room and b.id=${before ?? null}::uuid))
    and (${anchor ?? null}::uuid is null or (m.created_at,m.id)<=(select b.created_at,b.id from commercial_billing.market_messages b where b.room=m.room and b.id=${anchor ?? null}::uuid))
    order by m.created_at desc,m.id desc limit 41`;
  let messages = await readPage();
  const focusedHistory = !!focus && !before && !messages.slice(0, 40).some(message => message.id === focus);
  if (focusedHistory) messages = await readPage(focus);
  return {
    rooms,
    focusedHistory,
    messages: messages.slice(0, 40).reverse(),
    more: messages.length > 40,
  };
}

export async function writeConversation(
  tx: Sql,
  member: string,
  environment: BillingEnvironment,
  input: ConversationInput,
  party: (tx: Sql, other: string) => Promise<void>,
) {
  if (input.kind === "report" || input.kind === "block") {
    const [result]=await tx`select commercial_billing.market_message_safety(${input.message},${input.kind},${input.reason}) recorded`;
    return {recorded: result.recorded as boolean};
  }
  if (input.kind === "swap-chat") {
    const [deal] = await tx`with recursive chain as (
      select id,parent from commercial_billing.card_swaps where id=${input.offer}
        and (maker=${member} or taker=${member}) and state='OPEN' and expires>clock_timestamp()
      union
      select s.id,s.parent from commercial_billing.card_swaps s join chain child on child.parent=s.id
      where s.maker=${member} or s.taker=${member}
    )
    select l.id listing,root.maker buyer,root.taker seller
    from chain join commercial_billing.card_swaps root on root.id=chain.id and root.parent is null
    join commercial_billing.listings l on l.card=root.requested and l.seller=root.taker
      and l.state='OPEN'
    join commercial_billing.audit a on a.actor=l.seller::text and a.action='market-request'
      and a.details->>'kind' in ('list','list-core-swap','list-for-swaps')
      and a.details->'result'->>'listing'=l.id::text and a.created_at<=root.created_at
    where commercial_billing.chat_pair(root.maker,root.taker,true)
      and commercial_billing.market_member_can_trade(root.maker)
      and commercial_billing.market_member_can_trade(root.taker)`;
    if (!deal) throw new ConversationUnavailable("Private chat is unavailable for this swap.");
    await party(tx, deal.buyer === member ? deal.seller : deal.buyer);
    const [control] = await tx`select * from commercial_billing.control where id`;
    if (control?.environment !== environment || !control.transfers_enabled)
      throw new ConversationUnavailable("Marketplace is paused.");
    assertCommercialApproval(control as Parameters<typeof assertCommercialApproval>[0], environment, "marketplaceTrading");
    const [available] = await tx`select m.swaps and p.is_open ok from commercial_billing.market_modes m
      cross join commercial_billing.market_period('swaps') p where m.singleton`;
    if (!available?.ok) throw new ConversationUnavailable("The swap period is closed.");
    await tx`insert into commercial_billing.market_conversations(listing,buyer,seller)
      values(${deal.listing},${deal.buyer},${deal.seller}) on conflict (listing,buyer) do nothing`;
    const [thread] = await tx`select id from commercial_billing.market_conversations
      where listing=${deal.listing} and buyer=${deal.buyer} and seller=${deal.seller}`;
    if (!thread) throw new ConversationUnavailable("Conversation unavailable.");
    return { room: thread.id as string };
  }
  if (!("request" in input))
    throw new ConversationUnavailable("Unknown action.");
  await tx`select pg_advisory_xact_lock(hashtextextended(${member}, 94213))`;
  const [prior] =
    await tx`select m.room,m.body,m.price,m.kind,m.suggested_price,c.listing,m.revision from commercial_billing.market_messages m
    join commercial_billing.market_conversations c on c.id=m.room where m.author=${member} and m.request_id=${input.request}`;
  if (prior) {
    if (
      prior.kind !== input.kind ||
      (input.room && prior.room !== input.room) ||
      (input.kind === "message" &&
        (prior.body !== input.body || prior.listing !== input.listing ||
          prior.suggested_price !== (input.suggestedPrice ?? null))) ||
      (input.kind === "price" &&
        (prior.price !== input.price || prior.revision !== input.revision))
    )
      throw new ConversationUnavailable("That request was already used.");
    return { room: prior.room as string };
  }
  const [control] = await tx`select * from commercial_billing.control where id`;
  if (control?.environment !== environment || !control.transfers_enabled)
    throw new ConversationUnavailable("Marketplace is paused.");
  assertCommercialApproval(
    control as Parameters<typeof assertCommercialApproval>[0],
    environment,
    "marketplaceTrading",
  );
  const [listing] =
    await tx`select l.*,d.rarity,m.purchases,m.swaps from commercial_billing.listings l
    join commercial_billing.cards k on k.id=l.card join commercial_billing.definitions d on d.id=k.definition
    join commercial_billing.packs p on p.id=k.pack join commercial_billing.market_modes m on m.singleton
    where l.id=${input.kind === "message" ? tx`${input.listing}::uuid` : tx`(select listing from commercial_billing.market_conversations where id=${input.room})`}
    and l.state='OPEN' and k.owner_id=l.seller and not k.locked and d.sport in('afl','nfl','nrl')
    and ${eligibleMarketPack(tx, environment)} for share of l`;
  if (!listing)
    throw new ConversationUnavailable("This listing is no longer available.");
  const [period] =
    await tx`select * from commercial_billing.market_period('swaps')`;
  const swaps =
    listing.swaps &&
    period.is_open &&
    (listing.rarity !== "CORE" || period.revision > 0);
  if (!(swaps || (listing.rarity !== "CORE" && listing.purchases)))
    throw new ConversationUnavailable("Trading is closed for this listing.");
  const [thread] = input.room
    ? await tx`select * from commercial_billing.market_conversations where id=${input.room} and listing=${listing.id}`
    : [];
  if ((input.room && !thread) || (!thread && listing.seller === member))
    throw new ConversationUnavailable("Conversation unavailable.");
  const buyer = thread?.buyer ?? member;
  const suggestion = input.kind === "message" ? input.suggestedPrice : undefined;
  if (suggestion !== undefined && (member !== buyer || listing.rarity === "CORE" ||
      !listing.purchases || suggestion >= Number(listing.price) ||
      input.kind !== "message" || input.body !== priceSuggestionText(suggestion))) {
    throw new ConversationUnavailable("Enter a lower whole-credit offer for this listing.");
  }
  await party(tx, listing.seller === member ? buyer : listing.seller);
  const [allowed] =
    await tx`select commercial_billing.market_member_can_trade(${buyer}) and commercial_billing.market_member_can_trade(${listing.seller})
    and commercial_billing.chat_pair(${buyer},${listing.seller},true) ok`;
  if (!allowed?.ok)
    throw new ConversationUnavailable(
      "Messaging is unavailable for this trade.",
    );
  if (
    input.kind !== "message" &&
    (listing.seller !== member ||
      listing.rarity === "CORE" ||
      !listing.purchases)
  )
    throw new ConversationUnavailable(
      "Only the seller can offer a private price on a sale listing.",
    );
  if (
    input.kind === "price" &&
    (input.price >= Number(listing.price) ||
      input.revision !== listing.revision)
  )
    throw new ConversationUnavailable(
      "Review the asking price and enter a lower whole-credit amount.",
    );
  const [recent] =
    await tx`select count(*)::int total from commercial_billing.market_messages where author=${member} and created_at>now()-interval '1 minute'`;
  if (recent.total >= 12)
    throw new ConversationUnavailable(
      "Please wait a minute before sending another message.",
    );
  let room = thread?.id;
  if (!room) {
    await tx`insert into commercial_billing.market_conversations(listing,buyer,seller) values(${listing.id},${member},${listing.seller}) on conflict do nothing`;
    [{ id: room }] =
      await tx`select id from commercial_billing.market_conversations where listing=${listing.id} and buyer=${member}`;
  }
  if (input.kind !== "message")
    await tx`select pg_advisory_xact_lock(hashtextextended(${room}::text,94214))`;
  await tx`insert into commercial_billing.market_messages(room,author,request_id,kind,body,price,asking,revision,suggested_price)
    values(${room},${member},${input.request},${input.kind},${input.kind === "message" ? input.body : null},
      ${input.kind === "price" ? input.price : null},${input.kind === "price" ? listing.price : null},${input.kind === "price" ? listing.revision : null},${suggestion ?? null})`;
  return { room: room as string };
}

export async function confirmedSellerPrice(
  tx: Sql,
  member: string,
  id: string,
  listing: string,
) {
  const [thread] =
    await tx`select c.id from commercial_billing.market_conversations c join commercial_billing.market_messages m on m.room=c.id
    where m.id=${id} and c.listing=${listing} and c.buyer=${member}`;
  if (!thread) throw new ConversationUnavailable("Private offer unavailable.");
  await tx`select pg_advisory_xact_lock(hashtextextended(${thread.id}::text,94214))`;
  const [offer] =
    await tx`select m.price from commercial_billing.market_messages m join commercial_billing.market_conversations c on c.id=m.room
    join commercial_billing.listings l on l.id=c.listing
    where m.room=${thread.id} and m.id=${id} and m.kind='price' and m.author=c.seller
    and c.seller=l.seller and c.buyer=${member} and l.state='OPEN' and l.revision=m.revision
    and l.price=m.asking and m.created_at>clock_timestamp()-interval '24 hours'
    and not exists(select 1 from commercial_billing.market_messages n where n.room=m.room and n.kind in('price','withdraw') and (n.created_at,n.id)>(m.created_at,m.id))`;
  if (!offer)
    throw new ConversationUnavailable(
      "This private price expired or changed. Ask the seller for a new offer.",
    );
  return Number(offer.price);
}
