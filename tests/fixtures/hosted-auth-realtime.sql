-- Provider-owned objects required by migrations on the disposable test database.
alter table auth.users add column deleted_at timestamptz, add column created_at timestamptz default now();
create table auth.mfa_factors(user_id uuid,status text);
create schema realtime;
create table realtime.messages(extension text, topic text, payload jsonb, private boolean);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$select current_setting('realtime.topic',true)$$;
create function realtime.send(payload jsonb,event text,topic text,private boolean) returns void language sql as
  $$insert into realtime.messages values('broadcast',$3,$1,$4)$$;
