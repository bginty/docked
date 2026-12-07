// Use the latest decision on this one purpose independently of other analytics.
export const openConsentQuery = `select granted from private.consent_events
  where user_id=$1::uuid and purpose='native_app_opens'
  order by created_at desc, id desc limit 1`;

export const setOpenConsentQuery = `insert into private.consent_events(user_id,purpose,granted,version,actor,created_at)
  select $1::uuid,'native_app_opens',$2::boolean,$3::text,($1::uuid)::text,clock_timestamp()
  where (${openConsentQuery}) is distinct from $2::boolean`;

export const recordOpenQuery = `insert into private.native_app_opens(open_id)
  select $2::uuid where coalesce((${openConsentQuery}),false)
  on conflict (open_id) do nothing`;

export const countOpensQuery = `select count(*)::text as total from private.native_app_opens
  where sydney_day between $1::date and $2::date`;
