/** Supabase supplies these objects before application migrations are applied. */
export const hostedAuthAndRealtime = `
  alter table auth.users add column created_at timestamptz default now(), add column deleted_at timestamptz;
  create table auth.mfa_factors(user_id uuid,status text);
  create schema realtime;
  create table realtime.messages(extension text, topic text, payload jsonb, private boolean);
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable as $$select current_setting('realtime.topic',true)$$;
  create function realtime.send(payload jsonb,event text,topic text,private boolean) returns void language sql as
    $$insert into realtime.messages values('broadcast',$3,$1,$4)$$;`;
