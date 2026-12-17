import { eligibleMarketPack } from "./market-funding";
import type { Sql } from "postgres";
import { CommercialLedger } from "./commercial-ledger";
import {
  commercialMarketEnvelope,
  swapEnvelope,
  type SwapEnvelope,
} from "../core/commercial-market-command";
import { commercialCard } from "../core/commercial-presentation";
import { commercialSports, integer } from "../core/commercial-billing";
import { sellerQuote, commercialSaleFeePolicy } from "../core/credits-policy";
import { digest } from "../core/scoring-engine";
import { confirmedSellerPrice, ConversationUnavailable } from "./market-conversation";

type Access = {
  tradingEnabled: boolean;
  privateOffers?: boolean;
  /** Recheck verified session and set its claims on this exact transaction. */
  actor(tx: Sql): Promise<void>;
  /** Both parties' live eligibility and block visibility, evaluated in SQL. */
  party(tx: Sql, member: string): Promise<void>;
};
export class CommercialMarketRejected extends Error {}

/** Fixed-price operations share the existing ledger and refund provenance.
 * Every request, quote and settlement receipt is immutable and account-bound. */
export class CommercialMarketLedger extends CommercialLedger {
  private async swap(
    tx: Sql,
    member: string,
    command: SwapEnvelope["command"],
    access: Access,
  ) {
    const release =
      command.kind === "cancel-swap" || command.kind === "decline-swap";
    await this.control(tx, release ? undefined : "transfers_enabled");
    const [modes] =
      await tx`select swaps from commercial_billing.market_modes where singleton`;
    if (!release && (!access.tradingEnabled || !modes?.swaps))
      throw new CommercialMarketRejected("Card swaps are paused.");
    const [period] = await tx`select * from commercial_billing.market_period('swaps')`;
    const fee = period.revision > 0 ? 0 : 50;
    if (!release && (!period.is_open || !("fee" in command) || command.fee !== fee))
      throw new CommercialMarketRejected("The swap period or fee changed. Refresh your offer.");
    const lockCard = async (id: string, owner: string) => {
      const [card] =
        await tx`select c.id from commercial_billing.cards c join commercial_billing.packs p on p.id=c.pack
        join commercial_billing.definitions d on d.id=c.definition where c.id=${id} and c.owner_id=${owner}
        and not c.locked and d.sport in ('afl','nfl','nrl') and ${eligibleMarketPack(tx, this.environment)} for update of c`;
      if (!card)
        throw new CommercialMarketRejected(
          "Card ownership, funding or availability changed.",
        );
    };
    // All commercial settlements take this same transaction lock before touching wallets or cards.
    await tx`update commercial_billing.card_swaps set state='EXPIRED' where state='OPEN' and expires<=clock_timestamp()`;
    const prior =
      command.kind === "offer-swap" ? command.parent : command.offer;
    const [offer] = prior
      ? await tx`select * from commercial_billing.card_swaps where id=${prior}
      and (maker=${member} or taker=${member}) for update`
      : [];
    if (prior && (!offer || offer.state !== "OPEN"))
      throw new CommercialMarketRejected("Offer is no longer open.");
    if (release) {
      if (
        (command.kind === "cancel-swap" ? offer.maker : offer.taker) !== member
      )
        throw new CommercialMarketRejected("Offer unavailable.");
      const status = command.kind === "cancel-swap" ? "CANCELLED" : "DECLINED";
      await tx`update commercial_billing.card_swaps set state=${status} where id=${offer.id}`;
      return { offer: offer.id, status };
    }
    if (command.kind === "offer-swap") {
      if (
        offer &&
        (offer.taker !== member || command.requested !== offer.offered)
      )
        throw new CommercialMarketRejected(
          "Counteroffer must request the original makerâ€™s card.",
        );
      const [target] = offer
        ? [{ seller: offer.maker }]
        : await tx`select l.seller from commercial_billing.listings l join commercial_billing.cards c on c.id=l.card
          join commercial_billing.definitions d on d.id=c.definition where l.card=${command.requested} and l.state='OPEN'
          and (d.rarity<>'CORE' or l.price=0) for update of l`;
      if (!target || target.seller === member)
        throw new CommercialMarketRejected(
          "A current counterparty listing is required.",
        );
      await this.accounts(tx, [member, target.seller]);
      for (const party of [member, target.seller]) {
        await access.party(tx, party);
        await this.noHold(tx, party);
      }
      await lockCard(command.offered, member);
      await lockCard(command.requested, target.seller);
      if (offer)
        await tx`update commercial_billing.card_swaps set state='COUNTERED' where id=${offer.id}`;
      const [result] =
        await tx`insert into commercial_billing.card_swaps(parent,maker,taker,offered,requested,fee)
        values(${prior ?? null},${member},${target.seller},${command.offered},${command.requested},${command.fee}) returning id,expires`;
      return {
        offer: result.id,
        expires: result.expires,
        status: "OPEN",
        fee,
      };
    }
    if (!offer || offer.taker !== member)
      throw new CommercialMarketRejected("Only the recipient may accept.");
    await this.accounts(tx, [offer.maker, offer.taker]);
    for (const party of [offer.maker, offer.taker]) {
      await access.party(tx, party);
      await this.noHold(tx, party);
    }
    await lockCard(offer.offered, offer.maker);
    await lockCard(offer.requested, offer.taker);
    const [other] =
      await tx`select 1 from commercial_billing.card_swaps where offered=${offer.requested} and state='OPEN' and id<>${offer.id}`;
    if (other)
      throw new CommercialMarketRejected(
        "Requested card reserved for another offer.",
      );
    if (offer.fee !== command.fee) throw new CommercialMarketRejected("The swap fee changed. Review a new offer.");
    const ref = "swap:" + offer.id;
    const funding = fee ? await this.spend(tx, offer.maker, fee, true) : [];
    if (fee) await this.journal(
      tx,
      ref,
      "CREDITS",
      offer.maker,
      "Completed card swap fee",
      null,
      [
        [`member:${offer.maker}`, -50],
        ["system:swap-fees", 50],
      ],
    );
    const [done] =
      await tx`update commercial_billing.card_swaps set state='COMPLETED' where id=${offer.id} and state='OPEN' and expires>clock_timestamp() returning id`;
    if (!done) throw new CommercialMarketRejected("Offer expired.");
    for (const [card, from, to] of [
      [offer.offered, offer.maker, offer.taker],
      [offer.requested, offer.taker, offer.maker],
    ]) {
      await tx`update commercial_billing.listings set state='CANCELLED' where card=${card} and state='OPEN'`;
      await tx`update commercial_billing.card_swaps set state='UNAVAILABLE' where requested=${card} and state='OPEN'`;
      await tx`update commercial_billing.cards set owner_id=${to} where id=${card} and owner_id=${from}`;
      await tx`insert into commercial_billing.ownership_events(card,from_member,to_member,reference) values(${card},${from},${to},${ref})`;
    }
    await this.audit(tx, member, "completed-swap", ref, {
      fee,
      payer: fee ? offer.maker : null,
      funding,
      offered: offer.offered,
      requested: offer.requested,
    });
    return { offer: offer.id, status: "COMPLETED", reference: ref, fee };
  }

  async command(member: string, input: unknown, access: Access): Promise<Record<string, any>> {
    const parsed = swapEnvelope.safeParse(input);
    const envelope = parsed.success
      ? parsed.data
      : commercialMarketEnvelope.parse(input);
    const command = envelope.command,
      reference = `market:${envelope.request}`,
      commandDigest = digest(command);
    return this.sql.begin(async (raw) => {
      const tx = raw as unknown as Sql;
      await tx`select pg_advisory_xact_lock(71820342)`;
      await access.actor(tx);
      const [prior] =
        await tx`select details from commercial_billing.audit where actor=${member} and action='market-request' and reference=${reference}`;
      if (prior) {
        if (prior.details.commandDigest !== commandDigest)
          throw new CommercialMarketRejected(
            "This request was already used for different listing details.",
          );
        return prior.details.result as Record<string, any>;
      }
      if (parsed.success) {
        await access.party(tx, member);
        const result = await this.swap(tx, member, parsed.data.command, access);
        await this.audit(tx, member, "market-request", reference, {
          kind: command.kind,
          commandDigest,
          result,
        });
        return result;
      }
      if (
        command.kind === "offer-swap" ||
        command.kind === "accept-swap" ||
        command.kind === "decline-swap" ||
        command.kind === "cancel-swap"
      )
        throw Error("Invalid swap");
      if (command.kind !== "cancel-listing") {
        const [modes] =
          await tx`select listings,purchases from commercial_billing.market_modes where singleton`;
        if (
          !(command.kind === "buy" || command.kind === "review-buy"
            ? modes?.purchases
            : modes?.listings)
        )
          throw new CommercialMarketRejected("Marketplace mode is paused.");
      }
      // Owner cancellations and confirmed receipts remain possible after an
      // emergency sales stop. No new purchase/listing/price change is admitted.
      if (command.kind !== "cancel-listing" && !access.tradingEnabled)
        throw new CommercialMarketRejected(
          "Card sales are temporarily unavailable.",
        );
      await this.control(
        tx,
        command.kind === "cancel-listing" ? undefined : "transfers_enabled",
      );
      await access.party(tx, member);
      if (command.kind !== "cancel-listing") await this.noHold(tx, member);
      let result: Record<string, any>;
      if ((command.kind === "list" || command.kind === "reprice-listing") &&
          (command.policy !== undefined || command.price > 40000) && command.policy !== commercialSaleFeePolicy)
        throw new CommercialMarketRejected("Review the current 5% seller fee before confirming this price.");
      if (command.kind === "list" || command.kind === "list-core-swap" || command.kind === "list-for-swaps") {
        await this.accounts(tx, [member]);
        const [card] =
          await tx`select c.id,d.sport,d.rarity from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition join commercial_billing.packs p on p.id=c.pack where c.id=${command.card} and c.owner_id=${member} and not c.locked and ${eligibleMarketPack(tx, this.environment)} for update of c`;
        if (!card || !commercialSports.includes(card.sport))
          throw new CommercialMarketRejected(
            "Only an owned, opened commercial card can be listed.",
          );
        const swapOnly = command.kind !== "list";
        if ((card.rarity === "CORE" && !swapOnly) || (card.rarity !== "CORE" && command.kind === "list-core-swap"))
          throw new CommercialMarketRejected("Core cards can only be listed for swaps.");
        if (swapOnly && !(await tx`select 1 from commercial_billing.market_period('swaps') p
          join commercial_billing.market_modes m on m.singleton where m.swaps and p.revision>0 and p.is_open`).length)
          throw new CommercialMarketRejected("Swap listings require an open trade period.");
        if (
          (
            await tx`select id from commercial_billing.listings where card=${command.card} and state='OPEN'`
          ).length
        )
          throw new CommercialMarketRejected("This card is already listed.");
        const [row] =
          await tx`insert into commercial_billing.listings(card,seller,price,fee_policy) values(${command.card},${member},${command.kind === "list" ? command.price : 0},${commercialSaleFeePolicy}) returning id,revision`;
        result = {
          listing: row.id,
          card: command.card,
          status: "OPEN",
          revision: row.revision,
          ...(command.kind === "list" ? sellerQuote(command.price, commercialSaleFeePolicy) : { preference: "swap" }),
        };
      } else {
        const [listing] =
          await tx`select * from commercial_billing.listings where id=${command.listing} for update`;
        if (!listing)
          throw new CommercialMarketRejected("Listing unavailable.");
        if (
          command.kind === "cancel-listing" ||
          command.kind === "reprice-listing"
        ) {
          if (listing.seller !== member)
            throw new CommercialMarketRejected(
              "Only the seller can change this listing.",
            );
          if (
            listing.state !== "OPEN" ||
            (command.expectedRevision !== undefined &&
              command.expectedRevision !== listing.revision)
          )
            throw new CommercialMarketRejected(
              "Listing changed; refresh its current details.",
            );
          if (command.kind === "cancel-listing") {
            await tx`update commercial_billing.listings set state='CANCELLED' where id=${listing.id}`;
            result = {
              listing: listing.id,
              card: listing.card,
              status: "CANCELLED",
              revision: listing.revision,
            };
          } else {
            if (integer(listing.price) === 0)
              throw new CommercialMarketRejected("Remove this swap listing before setting a sale price.");
            const [owned] =
              await tx`select id from commercial_billing.cards where id=${listing.card} and owner_id=${member} and not locked for update`;
            if (!owned) throw new CommercialMarketRejected("Card unavailable.");
            if ((await tx`select 1 from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition where c.id=${listing.card} and d.rarity='CORE'`).length)
              throw new CommercialMarketRejected("Core cards cannot be repriced or sold.");
            await tx`update commercial_billing.listings set price=${command.price},fee_policy=${commercialSaleFeePolicy},revision=revision+1 where id=${listing.id}`;
            result = {
              listing: listing.id,
              card: listing.card,
              status: "OPEN",
              revision: listing.revision + 1,
              ...sellerQuote(command.price, commercialSaleFeePolicy),
            };
          }
        } else {
          if (integer(listing.price) === 0)
            throw new CommercialMarketRejected("This card is available for swaps only.");
          if (listing.seller === member || listing.state !== "OPEN")
            throw new CommercialMarketRejected(
              "Listing is no longer available for purchase.",
            );
          await access.party(tx, listing.seller);
          await this.noHold(tx, listing.seller);
          const [card] =
            await tx`select c.id,c.definition,c.serial,d.player_id,d.sport,d.rarity,d.lifetime_cap,commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as snapshot from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition join commercial_billing.packs p on p.id=c.pack where c.id=${listing.card} and c.owner_id=${listing.seller} and not c.locked and ${eligibleMarketPack(tx, this.environment)} for update of c`;
          if (!card || !commercialSports.includes(card.sport))
            throw new CommercialMarketRejected("Card unavailable.");
          if (card.rarity === "CORE")
            throw new CommercialMarketRejected("Core cards are available for swaps only.");
          const snapshot = commercialCard(
            { ...card, serial: integer(card.serial) } as Parameters<
              typeof commercialCard
            >[0],
            false,
          );
          const privateOffer = command.privateOffer;
          if (privateOffer && !access.privateOffers)
            throw new CommercialMarketRejected(
              "Private offers are unavailable.",
            );
          const price = privateOffer
            ? await confirmedSellerPrice(tx, member, privateOffer, listing.id)
            : integer(listing.price);
          const quote = sellerQuote(
            price,
            privateOffer ? commercialSaleFeePolicy : listing.fee_policy,
          );
          if (command.kind === "review-buy") {
            result = {
              review: envelope.request,
              ...(privateOffer ? { privateOffer } : {}),
              listing: listing.id,
              card: listing.card,
              revision: listing.revision,
              ...quote,
              expires: Date.now() + 5 * 60000,
              cardSnapshot: snapshot,
            };
          } else {
            const [review] =
              await tx`select details from commercial_billing.audit where actor=${member} and action='market-request' and reference=${"market:" + command.review}`;
            const accepted = review?.details.result;
            if (
              review?.details.kind !== "review-buy" ||
              accepted?.listing !== listing.id ||
              accepted.card !== listing.card ||
              accepted.revision !== listing.revision ||
              accepted.privateOffer !== privateOffer ||
              accepted.price !== quote.price ||
              accepted.policy !== quote.policy ||
              command.policy !== quote.policy ||
              command.expectedPrice !== quote.price ||
              !Number.isSafeInteger(accepted.expires) ||
              accepted.expires <= Date.now() ||
              digest(accepted.cardSnapshot) !== digest(snapshot)
            )
              throw new CommercialMarketRejected(
                "Purchase review changed or expired; review the current listing again.",
              );
            // The seller's immutable offer and buyer's reviewed confirmation bind this adjustment.
            // Both updates commit together. Other buyers can only see the public ask or a closed sale.
            if (privateOffer) {
              await tx`update commercial_billing.listings set price=${price},fee_policy=${commercialSaleFeePolicy},
                revision=revision+1 where id=${listing.id}`;
            }
            const sale = await this.settleListing(
              tx,
              member,
              listing.id,
              quote.price,
              listing.revision + (privateOffer ? 1 : 0),
              async (transaction) => access.actor(transaction),
            );
            const [settled] =
              await tx`select sold_at from commercial_billing.listings where id=${listing.id}`;
            result = {
              listing: listing.id,
              card: listing.card,
              status: "SOLD",
              ...sale,
              receipt: {
                reference: "sale:" + listing.id,
                ...(privateOffer
                  ? { privateOffer, askingPrice: integer(listing.price) }
                  : {}),
                at: new Date(settled.sold_at).getTime(),
                ...quote,
                cardSnapshot: snapshot,
              },
            };
          }
        }
      }
      await this.audit(tx, member, "market-request", reference, {
        kind: command.kind,
        commandDigest,
        result,
        policy: result.policy ?? result.receipt?.policy ?? null,
      });
      return result;
    }).catch((error: unknown) => {
      if (error instanceof ConversationUnavailable) throw new CommercialMarketRejected(error.message);
      if (error instanceof Error && error.message === "Verified in-app credit purchase required for each trading member")
        throw new CommercialMarketRejected("Both members need a verified in-app credit purchase to trade.");
      throw error;
    });
  }
}
