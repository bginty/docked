import { creditName, productName } from "../brand/customer-brand";
import { eligibleMarketLot, eligibleMarketPack, unreservedCredits } from "./market-funding";
import type { Sql } from "postgres";
import { publishedAverages } from "./published-player-averages";
import { z } from "zod";
import { createHash } from "node:crypto";
import { commercialCard, commercialSeasonCard } from "../core/commercial-presentation";
import {
  assertCommercialApproval,
  commercialSports,
  integer,
} from "../core/commercial-billing";
import { sellerQuote, commercialSaleFeePolicy } from "../core/credits-policy";
import {
  marketQuery,
  type MarketplaceView,
  type SwapChoice,
  type SwapInventory,
} from "../core/marketplace";
import type { CommercialLedger } from "./commercial-ledger";

/** Bounded commercial-only projection. No synthetic aggregate/wallet conversion,
 * unlisted third-party inventory, account identifiers or refund details exposed. */
export class CommercialMarketView {
  constructor(
    private ledger: CommercialLedger,
    private member: string,
    private authorize: (tx: Sql) => Promise<void>,
    private versions: { terms: string; privacy: string },
    private tradingGate = false,
  ) {}
  async read(input: unknown): Promise<MarketplaceView>;
  async read(input: unknown, view: "swap-cards"): Promise<SwapInventory>;
  async read(input: unknown, view?: "swap-cards"): Promise<MarketplaceView | SwapInventory> {
    const q = marketQuery.parse(input);
    if (
      !commercialSports.includes(q.sport as (typeof commercialSports)[number])
    )
      throw Error("Marketplace sport or feature unavailable");
    const scope = createHash("sha256")
      .update(this.member + JSON.stringify({ ...q, cursor: "" }))
      .digest("hex");
    const page = q.cursor
      ? z
          .object({
            scope: z.literal(scope),
            offset: z.number().int().min(0).max(100000),
            revision: z.string().regex(/^[a-f0-9]{32}$/),
          })
          .strict()
          .parse(JSON.parse(Buffer.from(q.cursor, "base64url").toString()))
      : { offset: 0, revision: null };
    return this.ledger.sql.begin(
      "isolation level repeatable read read only",
      async (raw) => {
        const sql = raw as unknown as Sql;
        await this.authorize(sql);
        const [control] =
          await sql`select * from commercial_billing.control where id`;
        if (control?.environment !== this.ledger.environment)
          throw Error("Marketplace environment mismatch");
        let trading = false;
        try {
          assertCommercialApproval(
            control as Parameters<typeof assertCommercialApproval>[0],
            this.ledger.environment,
            "marketplaceTrading",
          );
          trading = this.tradingGate && control.transfers_enabled === true;
        } catch {}
        const [period] = await sql`select revision,is_open,last_day::text from commercial_billing.market_period('swaps')`;
        const purchaseRequired = trading && !(await sql`select commercial_billing.market_member_can_trade(${this.member}::uuid) ok`)[0].ok;
        trading = trading && !purchaseRequired;
        const [{ hasSwaps }] =
          await sql`select to_regclass('commercial_billing.card_swaps') is not null as "hasSwaps"`;
        const [modes] =
          trading && hasSwaps
            ? await sql`select listings,purchases,swaps from commercial_billing.market_modes where singleton`
            : [];
        const choice = (r: Record<string, any>): SwapChoice => {
          const { name, team, position, eligible_positions, colour, accentColour, verifiedJerseyNumber } = commercialSeasonCard.parse(r.snapshot);
          return { id: r.id, name, team, position, eligible_positions, colour, accentColour, verifiedJerseyNumber,
            rarity: r.rarity, sport: r.sport, serial: integer(r.serial), max_supply: r.lifetime_cap ?? 0 };
        };
        const choicePageSize = 12;
        const offersEnabled = trading && modes?.swaps === true && period.is_open === true;
        const eligible = sql`select c.id,commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as snapshot,d.rarity,d.sport,d.lifetime_cap,c.serial
          from commercial_billing.cards c join commercial_billing.packs p on p.id=c.pack join commercial_billing.definitions d on d.id=c.definition
          where c.owner_id=${this.member} and not c.locked and d.sport in ('afl','nfl','nrl') and ${eligibleMarketPack(sql, this.ledger.environment)}
          ${q.swapSport ? sql`and d.sport=${q.swapSport}` : sql``}
          and (d.rarity<>'CORE' or ${period.revision>0})
          and not exists(select 1 from commercial_billing.listings l where l.card=c.id and l.state='OPEN')
          and not exists(select 1 from commercial_billing.card_swaps s where s.offered=c.id and s.state='OPEN' and s.expires>clock_timestamp())
          and (${q.sell || ""} = '' or c.id::text=${q.sell || ""})`;
        const search = q.swapSearch ?? "";
        const serial = /^#?\s*\d+$/.test(search) ? search.replace(/^#?\s*0*(?=\d)/, "") : "";
        const matches = sql`where true
          ${q.swapRarity ? sql`and rarity=${q.swapRarity}` : sql``}
          ${q.swapPosition ? sql`and (snapshot->>'position'=${q.swapPosition} or snapshot->'eligible_positions' ? ${q.swapPosition})` : sql``}
          ${serial ? sql`and serial::text=${serial}` : search ? sql`and (
            strpos(lower(snapshot->>'name'),lower(${search}))>0 or
            strpos(lower(snapshot->>'team'),lower(${search}))>0)` : sql``}
          order by (id::text=${q.give || ""}) desc,snapshot->>'name',id
          limit ${choicePageSize + 1} offset ${(q.swapPage ?? 0) * choicePageSize}`;
        // Only project the member's eligible cards while typing. Facets cover
        // the chosen sport before filtering, even on an empty results page.
        if (view === "swap-cards") {
          const [inventory] = offersEnabled ? await sql`
            with eligible as (${eligible})
            select array(select distinct pos from eligible cross join lateral jsonb_array_elements_text(coalesce(snapshot->'eligible_positions',jsonb_build_array(snapshot->>'position'))) pos order by 1) positions,
              (select json_agg(page) from (select * from eligible ${matches}) page) cards` : [];
          const rows = inventory?.cards ?? [];
          return {
            member: this.member, offersEnabled,
            swapPositions: inventory?.positions ?? [],
            swapCards: rows.slice(0, choicePageSize).map(choice),
            moreSwapCards: rows.length > choicePageSize,
          };
        }
        const choices = offersEnabled && (q.tab === "swaps" || q.listing || q.sell || q.give || q.swapPage !== undefined)
          ? await sql`select * from (${eligible}) available ${matches}` : [];
        const [notice] = hasSwaps
          ? await sql`select reference, kind, created_at from commercial_billing.market_outbox where recipient=${this.member} order by created_at desc, reference desc limit 1`
          : [];
        const [incoming] = hasSwaps
          ? await sql`select count(*)::int total from commercial_billing.card_swaps
              where taker=${this.member} and state='OPEN' and expires>now()`
          : [];
        const swaps =
          q.tab === "swaps" && hasSwaps
            ? await sql`select s.id,s.taker=${this.member} incoming,s.parent is not null as counter,s.fee,s.expires,
          case when s.state='OPEN' and s.expires<=clock_timestamp() then 'EXPIRED' else s.state end status,
          jsonb_build_object('id',a.id,'sport',da.sport,'snapshot',commercial_billing.season_face(da.sport,da.player_id,da.snapshot),'rarity',da.rarity,'lifetime_cap',da.lifetime_cap,'serial',a.serial) a,
          jsonb_build_object('id',b.id,'sport',db.sport,'snapshot',commercial_billing.season_face(db.sport,db.player_id,db.snapshot),'rarity',db.rarity,'lifetime_cap',db.lifetime_cap,'serial',b.serial) b
          from commercial_billing.card_swaps s join commercial_billing.cards a on a.id=s.offered join commercial_billing.cards b on b.id=s.requested
          join commercial_billing.definitions da on da.id=a.definition join commercial_billing.definitions db on db.id=b.definition
          where s.maker=${this.member} or s.taker=${this.member} order by s.created_at desc,s.id limit 100`
            : [];
        const base = sql`select l.id,l.card,l.seller,l.buyer,l.price,l.fee_policy,l.revision,l.state,l.fee,l.net,l.sold_at,
    c.definition,c.serial,c.owner_id,c.locked,d.player_id,d.sport,d.rarity,d.lifetime_cap,commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as snapshot,
    coalesce((select min(a.created_at) from commercial_billing.audit a where a.action='market-request' and a.details->'result'->>'listing'=l.id::text and a.details->>'kind'='list'),p.created_at) created_at,
    (select max(a.created_at) from commercial_billing.audit a where a.action='market-request' and a.details->'result'->>'listing'=l.id::text and a.details->>'kind'='cancel-listing') cancelled_at,
    (select a.details->'result'->'receipt' from commercial_billing.audit a where a.action='market-request' and a.details->'result'->>'listing'=l.id::text and a.details->>'kind'='buy' order by a.id limit 1) receipt
    from commercial_billing.listings l join commercial_billing.cards c on c.id=l.card join commercial_billing.definitions d on d.id=c.definition join commercial_billing.packs p on p.id=c.pack
    where d.sport=${q.sport} and p.opened_at is not null and (
     (${q.tab}='activity' and ((l.state='SOLD' and (l.seller=${this.member} or l.buyer=${this.member})) or (l.state='CANCELLED' and l.seller=${this.member})))
     or (${q.tab}='listings' and l.seller=${this.member} and l.state='OPEN')
     or (${q.tab}='browse' and l.state='OPEN' and not c.locked and c.owner_id=l.seller
       and ((l.price>0 and d.rarity<>'CORE') or (l.price=0 and ${!!modes?.swaps && period.revision>0 && period.is_open}))
       and ${eligibleMarketPack(sql, this.ledger.environment)} and commercial_billing.market_party_allowed(${this.member}::uuid,l.seller,${this.versions.terms},${this.versions.privacy})))`;
        const filtered = sql`select * from (${base}) r where
    (${q.listing}='' or id::text=${q.listing}) and (${q.sale}='' or id::text=${q.sale})
    and (${q.q}='' or strpos(lower(snapshot->>'name'),lower(${q.q}))>0)
    and (${q.team}='' or snapshot->>'team'=${q.team}) and (${q.position}='' or snapshot->>'position'=${q.position} or snapshot->'eligible_positions' ? ${q.position})
    and (${q.rarity}='' or rarity=${q.rarity}) and price between ${q.min} and ${q.max}
    and (${q.listingType}='all' or (${q.listingType}='sale' and price>0) or (${q.listingType}='swap' and price=0))
    and (${q.tab}<>'browse' or ${q.own}='include' or (${q.own}='only' and seller=${this.member}) or (${q.own}='exclude' and seller<>${this.member}))
    and ${q.round === ""} and (${q.playable}='' or false)
    and (${q.available}='' or (snapshot->>'status'='active' and coalesce((snapshot->>'observedAt')::numeric,0) between extract(epoch from clock_timestamp()-interval '72 hours')*1000 and extract(epoch from clock_timestamp())*1000))
    and (${q.tab}<>'activity' or ${q.activityType}='all' or (${q.activityType}='purchase' and buyer=${this.member}) or (${q.activityType}='sale' and seller=${this.member} and state='SOLD') or (${q.activityType}='cancellation' and state='CANCELLED'))`;
        const [summary] =
          await sql`select count(*)::int total,md5(coalesce(string_agg(id::text||':'||revision||':'||state||':'||price,',' order by id),'')) revision from (${filtered}) f`;
        if (page.revision !== null && page.revision !== summary.revision)
          throw Error("Marketplace changed; refresh the first page");
        const order =
          q.tab === "activity"
            ? "coalesce(sold_at,cancelled_at,created_at) desc,id"
            : {
                newest: "created_at desc,id",
                "price-asc": "price,id",
                "price-desc": "price desc,id",
                "best-value": "average_score / nullif(price,0) desc nulls last,id",
                rarity:
                  "case rarity when 'ICON' then 6 when 'LEGENDARY' then 5 when 'ULTRA_RARE' then 4 when 'ELITE' then 3 else 2 end desc,id",
              }[q.sort];
        const averages = publishedAverages(q.sport);
        const ranked = q.sort === "best-value"
          ? sql`select filtered.*, (${sql.json(averages)}::jsonb ->> player_id::text)::float8 average_score from (${filtered}) filtered`
          : filtered;
        const records =
          await sql`select f.*, commercial_billing.market_listing_seller_handle(f.id) as seller_handle
            from (${ranked}) f order by ${sql.unsafe(order)} limit ${q.limit + 1} offset ${page.offset}`;
        const [facets] =
          await sql`select coalesce(jsonb_agg(distinct snapshot->>'team'),'[]') teams,coalesce(jsonb_agg(distinct pos),'[]') positions from (${base}) f cross join lateral jsonb_array_elements_text(coalesce(snapshot->'eligible_positions',jsonb_build_array(snapshot->>'position'))) pos`;
        const [balance] =
          await sql`select coalesce(sum(${unreservedCredits(sql)}),0)::text amount,exists(select 1 from commercial_billing.recovery_cases where member_id=${this.member} and state='OPEN') held from commercial_billing.lots l where member_id=${this.member} and ${eligibleMarketLot(sql, this.ledger.environment)}`;
        const amount = integer(balance.amount);
        const decorate = (r: any): MarketplaceView["rows"][number]["card"] => ({
          ...commercialCard(
            { ...r, id: r.card ?? r.id, serial: integer(r.serial) },
            trading && !r.locked,
          ),
          salary: null,
          salaryRules: null,
          ownerReservations: [],
          fresh: false,
          eligible: false,
          fixture: null,
          transferReason: r.locked
            ? "This card is temporarily held."
            : r.owner_id !== this.member &&
                r.state === "OPEN" &&
                r.owner_id !== r.seller
              ? "Ownership changed; refresh the listing."
              : "",
          availability:
            "Permanent collectible. Current player availability is checked separately.",
          gameplay:
            "Practice competitions only. Scored competitions and prizes are disabled.",
        });
        const rows: MarketplaceView["rows"] = records
          .slice(0, q.limit)
          .map((r) => ({
            id: r.id,
            card: decorate(r),
            averageScore: averages[r.player_id] ?? null,
            revision: r.revision,
            own: r.seller === this.member,
            seller: r.seller_handle ? `@${r.seller_handle}` : `${productName} member`,
            price: integer(r.price),
            preference: integer(r.price) === 0 ? "swap" : "sell",
            status: r.state,
            version: r.revision,
            createdAt: new Date(r.created_at).getTime(),
            cancelledAt: r.cancelled_at
              ? new Date(r.cancelled_at).getTime()
              : null,
            quote: r.state === "SOLD"
              ? { price: integer(r.price), fee: integer(r.fee), net: integer(r.net), policy: r.fee_policy }
              : integer(r.price) === 0 ? { price: 0, fee: 0, net: 0, policy: r.fee_policy } : sellerQuote(integer(r.price), r.fee_policy),
            receipt:
              r.seller === this.member || r.buyer === this.member
                ? r.receipt
                : null,
            direction: r.seller === this.member ? "Sale" : "Purchase",
          }));
        const inventory: MarketplaceView["inventory"] = [];
        let outgoingSwap = false;
        if (q.sell) {
          if (hasSwaps) {
            const [offer] = await sql`select exists(select 1 from commercial_billing.card_swaps
              where maker=${this.member} and offered::text=${q.sell} and state='OPEN' and expires>clock_timestamp()) pending`;
            outgoingSwap = offer.pending;
          }
          const [r] =
            await sql`select c.id,c.definition,c.serial,c.owner_id,c.locked,d.player_id,d.sport,d.rarity,d.lifetime_cap,commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as snapshot,(select id from commercial_billing.listings where card=c.id and state='OPEN') listing_id from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition join commercial_billing.packs p on p.id=c.pack where c.id::text=${q.sell} and c.owner_id=${this.member} and d.sport=${q.sport} and ${eligibleMarketPack(sql, this.ledger.environment)}`;
          if (r)
            inventory.push({
              ...decorate(r),
              listingId: r.listing_id ?? null,
              listed: !!r.listing_id,
            });
        }
        const next =
          records.length > q.limit
            ? Buffer.from(
                JSON.stringify({
                  scope,
                  offset: page.offset + q.limit,
                  revision: summary.revision,
                }),
              ).toString("base64url")
            : null;
        const activity: MarketplaceView["activity"] =
          q.tab === "activity"
            ? rows.map((r) => ({
                id: "listing:" + r.id,
                kind:
                  r.status === "CANCELLED"
                    ? "cancellation"
                    : r.own
                      ? "sale"
                      : "purchase",
                status: r.status,
                at: r.receipt?.at ?? r.cancelledAt,
                description:
                  r.card.name + " · " + r.card.tier + " · #" + r.card.serial,
                reference: r.receipt?.reference ?? r.id,
                listing: r.id,
                card: r.card,
                ...(r.receipt
                  ? {
                      price: r.receipt.price,
                      fee: r.receipt.fee,
                      net: r.receipt.net,
                    }
                  : {}),
              }))
            : [];
        return {
          member: this.member,
          outgoingSwap,
          purchaseRequired,
          tradingEnabled: trading && modes?.listings === true,
          purchaseEnabled: trading && modes?.purchases === true,
          offersEnabled,
          swapFee: period.revision ? 0 : 50,
          seasonalSwaps: period.revision > 0,
          freePeriodEnd: period.revision && period.is_open ? period.last_day : null,
          swapInboxAvailable: hasSwaps,
          pendingIncomingSwaps: incoming?.total ?? 0,
          conversationsEnabled: this.tradingGate && process.env.DOCKED_MARKET_CONVERSATIONS === "true",
          marketUpdate: notice
            ? {
                reference: notice.reference,
                kind: notice.kind,
                at: new Date(notice.created_at).toISOString(),
              }
            : null,
          swapCards: choices.slice(0, choicePageSize).map(choice),
          moreSwapCards: choices.length > choicePageSize,
          swaps: swaps.map((s) => ({
            id: s.id,
            incoming: s.incoming,
            counter: s.counter,
            status: s.status,
            fee: s.fee,
            expires: new Date(s.expires).toISOString(),
            given: choice(s.incoming ? s.b : s.a),
            received: choice(s.incoming ? s.a : s.b),
          })),
          activity,
          activityTotal: q.tab === "activity" ? summary.total : 0,
          activityNext: q.tab === "activity" ? next : null,
          serverTime: Date.now(),
          query: q,
          wallet: {
            available: amount,
            pending: 0,
            reserved: 0,
            withdrawable: 0,
            total: amount,
            heldAvailable: balance.held ? amount : 0,
            spendable: balance.held ? 0 : amount,
            label: `${creditName} available to spend`,
            withdrawableIsSubset: true,
            restricted: amount,
          },
          policy: commercialSaleFeePolicy,
          rows: q.tab === "activity" ? [] : rows,
          total: summary.total,
          next: q.tab === "activity" ? null : next,
          inventoryTotal: inventory.length,
          inventory,
          positions: facets.positions,
          teams: facets.teams,
          rounds: [],
        };
      },
    );
  }
}
