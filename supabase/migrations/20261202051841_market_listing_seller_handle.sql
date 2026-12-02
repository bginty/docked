-- Only expose the public handle attached to the seller of an existing open listing.
create function commercial_billing.market_listing_seller_handle(p_listing uuid)
returns text language sql stable security definer set search_path = '' as $$
  select seller.handle
  from commercial_billing.listings listing
  join private.social_profiles seller on seller.user_id = listing.seller
  left join private.social_profiles viewer on viewer.user_id = auth.uid()
  where listing.id = p_listing and listing.state = 'OPEN'
    and private.active_member_session()
    and seller.status in ('active', 'restricted')
    and private.social_profile_visible(viewer.id, seller.id)
$$;

revoke all on function commercial_billing.market_listing_seller_handle(uuid)
  from public, anon, authenticated, service_role, docked_app;
grant execute on function commercial_billing.market_listing_seller_handle(uuid)
  to docked_commercial_app;
