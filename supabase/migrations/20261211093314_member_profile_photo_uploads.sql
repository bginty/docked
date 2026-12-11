-- Existing media retains its post moderation state. Only a fresh, validated
-- avatar upload can make an image available for use as a profile picture.
set local lock_timeout = '3s';
alter table private.social_media
  add column upload_use text not null default 'post'
  check (upload_use in ('post', 'avatar', 'both'));

-- Isolated beta deployments use the same application with schema routing.
alter table if exists beta_private.social_media
  add column upload_use text not null default 'post'
  check (upload_use in ('post', 'avatar', 'both'));
