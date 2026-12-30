-- =====================================================================
-- RoomMate Migration Script: Room Viewing Appointments & Notifications
-- Safe & idempotent: preserves ALL existing users, listings, and data.
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Room viewing appointments table
create table if not exists public.viewing_appointments (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  tenant_id uuid not null references public.users(id) on delete cascade,
  landlord_id uuid not null references public.users(id) on delete cascade,
  scheduled_at timestamptz not null,
  status text not null default 'pending' check (
    status in ('pending', 'confirmed', 'rejected', 'reschedule_proposed', 'completed', 'cancelled')
  ),
  message text not null default '' check (char_length(message) <= 1000),
  landlord_note text not null default '' check (char_length(landlord_note) <= 1000),
  proposed_at timestamptz,
  rejection_reason text not null default '' check (char_length(rejection_reason) <= 1000),
  cancellation_reason text not null default '' check (char_length(cancellation_reason) <= 1000),
  confirmed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewing_appointments_not_self check (tenant_id <> landlord_id)
);

-- Race-condition-safe uniqueness: only ONE confirmed appointment per (listing_id, scheduled_at)
create unique index if not exists viewing_appointments_confirmed_slot_uidx
  on public.viewing_appointments(listing_id, scheduled_at)
  where status = 'confirmed';

-- Performance indexes
create index if not exists viewing_appointments_tenant_idx
  on public.viewing_appointments(tenant_id, scheduled_at desc);

create index if not exists viewing_appointments_landlord_idx
  on public.viewing_appointments(landlord_id, status, scheduled_at desc);

create index if not exists viewing_appointments_listing_idx
  on public.viewing_appointments(listing_id, scheduled_at);

create index if not exists viewing_appointments_status_idx
  on public.viewing_appointments(status);

-- Auto-update updated_at trigger
create or replace function public.set_viewing_appointments_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_viewing_appointments_updated_at on public.viewing_appointments;
create trigger trg_viewing_appointments_updated_at
before update on public.viewing_appointments
for each row execute function public.set_viewing_appointments_updated_at();

-- 2. Persistent notifications table (for offline & realtime delivery)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  data jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_read_idx
  on public.notifications(user_id, is_read, created_at desc);

-- 3. Keep RLS enabled with NO public policies (Express service-role only)
alter table public.viewing_appointments enable row level security;
alter table public.notifications enable row level security;

-- 4. Verify created tables
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('viewing_appointments', 'notifications')
order by table_name;
