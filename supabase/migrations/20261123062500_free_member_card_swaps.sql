-- Existing closed offers retain their original receipt terms.
-- An open fee-bearing offer must be closed before changing the schedule.
alter table commercial_billing.card_swaps
  alter column fee set default 0,
  drop constraint card_swaps_fee_check,
  add constraint card_swaps_fee_check check (
    fee = 0 or (fee = 50 and state <> 'OPEN')
  );

-- A stale application build must roll back its entire settlement if it tries
-- to book a swap fee. Past journal entries and receipts stay immutable.
alter table commercial_billing.journals
  add constraint no_new_swap_charge check (id not like 'swap:%') not valid;
