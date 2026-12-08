-- An existing swap is proof that this buyer has contacted this seller about
-- this listing. Either participant can then start the same private thread.
create policy seller_start_swap_conversation on commercial_billing.market_conversations
for insert to docked_commercial_app with check (
  seller = auth.uid()
  and commercial_billing.chat_pair(buyer, seller, true)
  and exists (
    select 1 from commercial_billing.listings l
    join commercial_billing.card_swaps s on s.requested = l.card and s.taker = l.seller
    where l.id = market_conversations.listing and l.state = 'OPEN'
      and l.seller = market_conversations.seller and s.maker = market_conversations.buyer
      and s.parent is null
      and exists (select 1 from commercial_billing.audit a
        where a.actor = l.seller::text and a.action = 'market-request'
          and a.details->>'kind' in ('list','list-core-swap','list-for-swaps')
          and a.details->'result'->>'listing' = l.id::text and a.created_at <= s.created_at)
      and s.state in ('OPEN', 'COUNTERED')
  )
);
