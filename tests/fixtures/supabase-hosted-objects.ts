/** Supabase supplies these objects before application migrations are applied. */
export const hostedAuthAndRealtime = `
  alter table auth.users add column if not exists raw_app_meta_data jsonb default '{}';
  alter table auth.users add column if not exists created_at timestamptz default now(), add column if not exists deleted_at timestamptz;
  -- Catalogue marker only. This isolated fixture stores no key and cannot read any decrypted material.
  create schema vault;
  -- The disposable database records job definitions without executing them.
  create schema cron;
  create table cron.disabled_jobs(id bigserial primary key, name text unique, schedule text, cmd text);
  create function cron.schedule(text,text,text) returns bigint language sql as $$
    insert into cron.disabled_jobs(name,schedule,cmd) values($1,$2,$3) on conflict(name) do update set schedule=excluded.schedule,cmd=excluded.cmd returning id
  $$;
  create table vault.secrets(name text primary key);
  insert into vault.secrets(name) values('withdrawal-evidence-v1');
  create table auth.mfa_amr_claims(session_id uuid references auth.sessions,created_at timestamptz,authentication_method text);
  create table auth.mfa_factors(user_id uuid,status text);
  create schema realtime;
  create table realtime.messages(extension text, topic text, payload jsonb, private boolean);
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable as $$select current_setting('realtime.topic',true)$$;
  create function realtime.send(payload jsonb,event text,topic text,private boolean) returns void language sql as
    $$insert into realtime.messages values('broadcast',$3,$1,$4)$$;`;
