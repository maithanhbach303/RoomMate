-- =====================================================================
-- RoomMate Migration Script: Centralized Notification Center
-- Extends public.notifications safely & idempotently (no data loss).
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  content text not null default '',
  reference_id uuid,
  reference_type text not null default 'system',
  data jsonb not null default '{}'::jsonb,
  dedupe_key text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Extend existing table if created by earlier appointment migration
alter table public.notifications
  add column if not exists content text not null default '',
  add column if not exists reference_id uuid,
  add column if not exists reference_type text not null default 'system',
  add column if not exists dedupe_key text;

-- Backfill content & reference_type for existing appointment notifications
update public.notifications
set content = body
where (content is null or content = '')
  and body is not null
  and body <> '';

update public.notifications
set reference_type = case
  when type like 'appointment_%' then 'appointment'
  when type like 'message_%' then 'conversation'
  when type like 'listing_%' then 'listing'
  else 'system'
end
where reference_type is null or reference_type = '' or reference_type = 'system';

-- Idempotency index to prevent duplicate notifications when events retry
create unique index if not exists notifications_user_dedupe_uidx
  on public.notifications(user_id, dedupe_key)
  where dedupe_key is not null;

-- Performance indexes for unread badge & filtered pagination
create index if not exists notifications_user_read_idx
  on public.notifications(user_id, is_read, created_at desc);

create index if not exists notifications_user_reftype_idx
  on public.notifications(user_id, reference_type, created_at desc);

create index if not exists notifications_user_created_idx
  on public.notifications(user_id, created_at desc);

-- Keep RLS enabled with NO public policies (Express service-role only)
alter table public.notifications enable row level security;

-- Verify resulting columns
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'notifications'
order by ordinal_position;
