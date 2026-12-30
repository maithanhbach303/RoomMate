-- =====================================================================
-- RoomMate Migration Script: Roommate Matching & Shared Room Groups
-- Safe & idempotent: preserves ALL existing users, listings, and data.
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Roommate profiles (one profile per user)
create table if not exists public.roommate_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade unique,
  title text not null default '',
  bio text not null default '' check (char_length(bio) <= 2000),
  age integer check (age is null or (age between 18 and 99)),
  show_age boolean not null default false,
  preferred_city text not null default '',
  preferred_district text not null default '',
  budget_min numeric(14, 0) not null default 0 check (budget_min >= 0),
  budget_max numeric(14, 0) not null default 0 check (budget_max >= budget_min),
  move_in_date date,
  preferred_roommates integer not null default 1 check (preferred_roommates between 1 and 10),
  preferred_gender text not null default 'any' check (preferred_gender in ('any', 'male', 'female')),
  lifestyle_preferences jsonb not null default '{}'::jsonb,
  matching_preferences jsonb not null default '{}'::jsonb,
  search_mode text not null default 'seeking_room' check (search_mode in ('seeking_room', 'has_room')),
  listing_id uuid references public.listings(id) on delete set null,
  cost_per_person numeric(14, 0) check (cost_per_person is null or cost_per_person >= 0),
  spots_available integer check (spots_available is null or spots_available >= 1),
  roommate_requirements text not null default '' check (char_length(roommate_requirements) <= 1500),
  is_active boolean not null default true,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Connection requests
create table if not exists public.roommate_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.users(id) on delete cascade,
  receiver_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  message text not null default '' check (char_length(message) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint roommate_requests_not_self check (sender_id <> receiver_id)
);

-- Prevent duplicate pending requests between the same sender & receiver
create unique index if not exists roommate_requests_pending_uidx
  on public.roommate_requests(sender_id, receiver_id)
  where status = 'pending';

-- 3. Accepted connections (canonical ordered pair)
create table if not exists public.roommate_connections (
  id uuid primary key default gen_random_uuid(),
  user_one_id uuid not null references public.users(id) on delete cascade,
  user_two_id uuid not null references public.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint roommate_connections_ordered_pair check (user_one_id < user_two_id),
  constraint roommate_connections_unique_pair unique (user_one_id, user_two_id)
);

-- 4. Shared room-search groups
create table if not exists public.roommate_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  created_by uuid not null references public.users(id) on delete cascade,
  total_budget numeric(14, 0) not null default 0 check (total_budget >= 0),
  preferred_city text not null default '',
  preferred_district text not null default '',
  target_occupants integer not null default 2 check (target_occupants between 2 and 12),
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Group members
create table if not exists public.roommate_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.roommate_groups(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null default 'invited' check (status in ('invited', 'accepted')),
  joined_at timestamptz not null default now(),
  constraint roommate_group_members_unique unique (group_id, user_id)
);

-- 6. Shared group favorite listings
create table if not exists public.roommate_group_favorites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.roommate_groups(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  added_by uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint roommate_group_favorites_unique unique (group_id, listing_id)
);

-- Auto-update updated_at trigger
create or replace function public.set_roommate_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_roommate_profiles_updated_at on public.roommate_profiles;
create trigger trg_roommate_profiles_updated_at
before update on public.roommate_profiles
for each row execute function public.set_roommate_updated_at();

drop trigger if exists trg_roommate_requests_updated_at on public.roommate_requests;
create trigger trg_roommate_requests_updated_at
before update on public.roommate_requests
for each row execute function public.set_roommate_updated_at();

drop trigger if exists trg_roommate_groups_updated_at on public.roommate_groups;
create trigger trg_roommate_groups_updated_at
before update on public.roommate_groups
for each row execute function public.set_roommate_updated_at();

-- Performance indexes
create index if not exists roommate_profiles_active_idx
  on public.roommate_profiles(is_active, is_hidden, preferred_city, preferred_district);
create index if not exists roommate_profiles_budget_idx
  on public.roommate_profiles(budget_min, budget_max);
create index if not exists roommate_requests_receiver_idx
  on public.roommate_requests(receiver_id, status, created_at desc);
create index if not exists roommate_requests_sender_idx
  on public.roommate_requests(sender_id, status, created_at desc);
create index if not exists roommate_connections_u1_idx
  on public.roommate_connections(user_one_id);
create index if not exists roommate_connections_u2_idx
  on public.roommate_connections(user_two_id);
create index if not exists roommate_group_members_user_idx
  on public.roommate_group_members(user_id, status);
create index if not exists roommate_group_favorites_group_idx
  on public.roommate_group_favorites(group_id, created_at desc);

-- Keep RLS enabled with NO public policies (Express service-role only)
alter table public.roommate_profiles enable row level security;
alter table public.roommate_requests enable row level security;
alter table public.roommate_connections enable row level security;
alter table public.roommate_groups enable row level security;
alter table public.roommate_group_members enable row level security;
alter table public.roommate_group_favorites enable row level security;

-- Quick verification output
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'roommate_profiles',
    'roommate_requests',
    'roommate_connections',
    'roommate_groups',
    'roommate_group_members',
    'roommate_group_favorites'
  )
order by table_name;
