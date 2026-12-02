-- The signed-in viewer is constant for a statement. Resolve it once for
-- history, its parent messages, and reactions while retaining per-author visibility.
alter policy lounge_visible on private.lounge_messages using (
  removed_at is null and (select private.lounge_actor(false)) is not null
  and private.social_profile_visible((select private.lounge_actor(false)), author_id, false)
);
alter policy lounge_reactions_visible on private.lounge_reactions using (
  exists (select 1 from private.lounge_messages m where m.id = message_id)
  and private.social_profile_visible((select private.lounge_actor(false)), profile_id, false)
);
