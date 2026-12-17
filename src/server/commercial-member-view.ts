import { publishedAverages } from "./published-player-averages";
import { createHash } from "node:crypto";
import { eligibleMarketPack } from "./market-funding";
import type { Sql } from "postgres";
import { z } from "zod";
import { commercialCard } from "../core/commercial-presentation";
import {
  assertCommercialApproval,
  commercialPack,
  commercialSports,
  type CommercialSport,
} from "../core/commercial-billing";
import { packOdds } from "../core/pack-odds";
import type { PackShopState } from "../core/pack-shop-state";
import {
  collectionQuery,
  collectionPageSize,
  type CollectionPage,
} from "../core/owned-collection";
import type { CommercialLedger } from "./commercial-ledger";
import { hasRequiredPackSupply } from "../core/commercial-pack-supply";
import { preservedCollectionCard } from "../core/preserved-collection";

/** Member ID comes only from the authenticated adapter. Read projections never
 * combine commercial amounts or instances with the test inventory. */
export class CommercialMemberView {
  constructor(
    private ledger: CommercialLedger,
    private member: string,
    private authorize: () => Promise<void>,
    private includePreserved = false,
    private marketEnabled = false,
    private averagesForSport = publishedAverages,
  ) {}
  async summary() {
    await this.authorize();
    const [row] = await this.ledger
      .sql`select count(*) filter(where opened_at is null)::int unopened,count(*) filter(where opened_at is not null)::int opened from commercial_billing.packs where member_id=${this.member}`;
    return {
      member: this.member,
      environment: "commercial",
      wallet: await this.ledger.wallet(this.member),
      packs: [],
      unopened: row.unopened,
      openedPacks: row.opened,
      swaps: [],
      portfolio: null,
    };
  }
  private async creditHistory(sql: Sql) {
    const rows = await sql`select j.id,j.created_at,j.reason,sum(l.amount)::text amount
      from commercial_billing.lines l join commercial_billing.journals j on j.id=l.journal
      where l.account=${"member:" + this.member} and j.unit='CREDITS'
      group by j.id order by j.created_at desc,j.id desc limit 50`;
    return rows.map((r) => ({
      id: String(r.id), at: new Date(r.created_at).toISOString(),
      label: String(r.reason), change: Number(r.amount),
    }));
  }
  async walletActivity() {
    await this.authorize();
    return this.ledger.sql.begin("isolation level repeatable read read only", async (raw) => {
      const sql = raw as unknown as Sql;
      const [control] = await sql`select environment from commercial_billing.control where id`;
      if (control?.environment !== this.ledger.environment) throw Error("Environment mismatch");
      return {
        member: this.member,
        wallet: await this.ledger.wallet(this.member, sql),
        history: await this.creditHistory(sql),
      };
    });
  }
  async packs(offset = 0, packId: string | null = null): Promise<
    PackShopState & {
      next: number | null;
      history: { id: string; at: string; label: string; change: number }[];
    }
  > {
    z.number().int().min(0).max(100000).parse(offset);
    if (packId !== null) z.uuid().parse(packId);
    await this.authorize();
    return this.ledger.sql.begin(
      "isolation level repeatable read read only",
      async (raw) => {
        const sql = raw as unknown as Sql;
        const [c] =
          await sql`select * from commercial_billing.control where id`;
        if (c?.environment !== this.ledger.environment)
          throw Error("Environment mismatch");
        let approved = false;
        try {
          assertCommercialApproval(
            c as Parameters<typeof assertCommercialApproval>[0],
            this.ledger.environment,
            "paidPackValidUntil",
          );
          approved = c.issuance_enabled === true;
        } catch {}
        const pool = await sql<
          { sport: string; rarity: string; players: number }[]
        >`select sport,rarity,count(distinct player_id)::int players from commercial_billing.definitions where approved and issued<lifetime_cap and commercial_billing.roster_can_issue(sport,player_id) group by sport,rarity`;
        const products: PackShopState["products"] = commercialSports.flatMap(
          (sport) =>
            (["STANDARD", "PREMIUM"] as const).flatMap((family) =>
              ([1, 3, 9] as const).map((size) => {
                const p = commercialPack(sport, family, size);
                const eligible = pool.filter(
                  (r) =>
                    r.sport === sport &&
                    p.weights[r.rarity as keyof typeof p.weights] > 0,
                );
                // The same rule is enforced again under issuance row locks.
                const available =
                  approved && hasRequiredPackSupply(p, eligible);
                return {
                  id: p.id,
                  name: p.name,
                  price: p.priceCredits,
                  tier: p.type,
                  cards: p.cards,
                  sport,
                  weights: p.weights,
                  odds: packOdds(p),
                  positions: [],
                  guaranteedSlots: p.guaranteedSlots,
                  duplicatePlayers: p.duplicatePlayers,
                  eligiblePlayers: eligible.reduce(
                    (n, r) => Math.max(n, r.players),
                    0,
                  ),
                  version: p.configurationHash,
                  available,
                  availabilityReason: available
                    ? null
                    : "This pack is not available for purchase. No credits will be taken.",
                  availabilityRetryable: true,
                };
              }),
            ),
        );
        const rows =
          await sql`select p.id,p.product,p.price,p.created_at,p.opened_at,coalesce(to_jsonb(p)->>'referral_spin_id',to_jsonb(p)->>'friend_claim') referral_spin_id,a.id award_id,a.reason award_reason from commercial_billing.packs p left join commercial_billing.pack_awards a on a.id=p.award_id where p.member_id=${this.member} ${packId ? sql`and p.id=${packId}::uuid` : sql``} order by p.created_at desc,p.id desc limit 51 offset ${offset}`;
        const history = await this.creditHistory(sql);
        const wallet = await this.ledger.wallet(this.member, sql);
        return {
          member: this.member,
          environment: "commercial",
          economyEnabled: true,
          wallet: { spendable: wallet.spendable, reviewRequired: wallet.reviewRequired },
          products,
          packs: rows.slice(0, 50).map((r) => ({
            id: r.id,
            status: r.opened_at ? "OPENED" : "SEALED",
            product: r.product.id,
            type: r.product.type,
            sport: r.product.sport,
            purchasedAt: new Date(r.created_at).getTime(),
            paidCredits: Number(r.price),
            referralReward: Boolean(r.referral_spin_id),
            award: r.award_id
              ? { id: r.award_id, reason: r.award_reason }
              : null,
            coupon: null,
            cardCount: r.product.cards,
            configuration: r.product.configurationHash,
            name: r.product.name,
            receipt: null,
          })),
          next: rows.length > 50 ? offset + 50 : null,
          history,
        };
      },
    );
  }
  async collection(input: unknown): Promise<CollectionPage> {
    const { cursor, ...q } = collectionQuery.parse(input);
    if (!commercialSports.includes(q.sport as CommercialSport))
      throw Error("Sport unavailable");
    await this.authorize();
    const scope = createHash("sha256")
      .update(this.member + JSON.stringify(q))
      .digest("hex");
    const page = cursor
      ? z
          .object({
            scope: z.literal(scope),
            offset: z.number().int().min(0).max(100000),
            revision: z.string().regex(/^[a-f0-9]{32}$/),
          })
          .strict()
          .parse(JSON.parse(Buffer.from(cursor, "base64url").toString()))
      : { offset: 0, revision: null };
    return this.ledger.sql.begin(
      "isolation level repeatable read read only",
      async (raw) => {
        const sql = raw as unknown as Sql;
        const [control] =
          await sql`select * from commercial_billing.control where id`;
        if (control?.environment !== this.ledger.environment)
          throw Error("Environment mismatch");
        let transfers = false;
        try {
          assertCommercialApproval(
            control as Parameters<typeof assertCommercialApproval>[0],
            this.ledger.environment,
            "marketplaceTrading",
          );
          transfers = this.marketEnabled && control.transfers_enabled === true &&
            (await sql`select commercial_billing.market_member_can_trade(${this.member}::uuid) ok`)[0].ok === true;
        } catch {}
        const commercial = sql`select c.id::text id,c.definition,c.serial,d.player_id,d.sport,d.rarity,d.lifetime_cap,commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as snapshot,(select max(e.created_at) from commercial_billing.ownership_events e where e.card=c.id and e.to_member=c.owner_id) acquired_at,null::jsonb preserved,(c.locked or not (${transfers ? eligibleMarketPack(sql, this.ledger.environment) : sql`true`})) locked from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition join commercial_billing.packs p on p.id=c.pack where c.owner_id=${this.member} and d.sport=${q.sport} and p.opened_at is not null`;
        const inventory = this.includePreserved
          ? sql`${commercial} union all select p.id,null::uuid,p.serial,null::uuid,${q.sport}::text,p.rarity,null::integer,p.snapshot,p.acquired_at,p.preserved,true from commercial_billing.preserved_collection_rows(${this.member}::uuid,${q.sport}) p where not exists(select 1 from commercial_billing.cards c where c.id::text=p.id)`
          : commercial;
        const averages = this.averagesForSport(q.sport);
        const projection = Object.keys(averages).length
          ? sql`(${sql.json(averages)}::jsonb ->> coalesce(player_id::text, preserved#>>'{card,canonical_player_id}', preserved#>>'{card,player_id}'))::float8`
          : sql`null::float8`;
        const source = sql`select inventory.*, ${projection} average_score from (${inventory}) inventory`;
        const threshold =
          q.average && q.average !== "any" && q.average !== "known"
            ? Number(q.average)
            : null;
        const scoresMatch =
          threshold !== null
            ? sql`average_score >= ${threshold}`
            : q.average === "known"
              ? sql`average_score is not null`
              : sql`true`;
        // Materialise the member-scoped projection once for all facets and counts.
        const match = sql`${scoresMatch} and (${q.rarity}='ALL' or rarity=${q.rarity}) and (${q.team}='' or snapshot->>'team'=${q.team}) and (${q.position}='' or snapshot->>'position'=${q.position} or snapshot->'eligible_positions' ? ${q.position}) and (${q.search}='' or strpos(lower((snapshot->>'name')||' '||(snapshot->>'team')||' '||serial::text),lower(${q.search}))>0)`;
        const [summary] = await sql`with owned as materialized (${source})
          select md5(coalesce(string_agg(to_jsonb(owned)::text,',' order by id),'')) revision,
            array_agg(distinct snapshot->>'team') teams,array(select distinct pos from owned cross join lateral jsonb_array_elements_text(coalesce(snapshot->'eligible_positions',jsonb_build_array(snapshot->>'position'))) pos order by 1) positions,
            count(*)::int total,count(*) filter(where ${match})::int filtered,
            (select coalesce(jsonb_object_agg(rarity,n),'{}'::jsonb) from
              (select rarity,count(*)::int n from owned group by rarity) tiers) counts from owned`;
        const filtered = sql`select * from (${source}) owned where ${match}`;
        const order = {
          average: "average_score desc nulls last,lower(snapshot->>'name'),id",
          recent: "acquired_at desc,id desc",
          name: "lower(snapshot->>'name'),id",
          serial: "serial,id",
          rarity:
            "case rarity when 'ICON' then 6 when 'LEGENDARY' then 5 when 'ULTRA_RARE' then 4 when 'ELITE' then 3 when 'RARE' then 2 else 1 end desc,id",
        }[q.sort];
        const changed =
          page.revision !== null && page.revision !== summary.revision;
        const rows = changed
          ? []
          : await sql`select * from (${filtered}) f order by ${sql.unsafe(order)} limit ${collectionPageSize} offset ${page.offset}`;
        return {
          member: this.member,
          sport: q.sport,
          supportsAverages: true,
          total: summary.total,
          filtered: summary.filtered,
          counts: summary.counts,
          teams: summary.teams ?? [],
          positions: summary.positions ?? [],
          revision: summary.revision,
          changed,
          cards: rows.map((r) => {
            const acquired = r.acquired_at
              ? new Date(r.acquired_at).toISOString()
              : null;
            if (r.preserved)
              return {
                ...preservedCollectionCard(r.preserved, acquired),
                averageScore: r.average_score ?? null,
              };
            return {
              ...commercialCard(
                {
                  ...r,
                  serial: Number(r.serial),
                } as Parameters<typeof commercialCard>[0],
                transfers && !r.locked,
              ),
              averageScore: r.average_score ?? null,
              inventory: "collectible",
              acquired_at: acquired,
            };
          }),
          next:
            !changed && page.offset + collectionPageSize < summary.filtered
              ? Buffer.from(
                  JSON.stringify({
                    scope,
                    offset: page.offset + collectionPageSize,
                    revision: summary.revision,
                  }),
                ).toString("base64url")
              : null,
        };
      },
    );
  }
}
