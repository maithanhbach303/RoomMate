-- RoomMate schema for Supabase (PostgreSQL)
create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id uuid primary key references public.users(id) on delete cascade,
  phone text not null default '',
  gender text not null default 'Không muốn tiết lộ',
  occupation text not null default '',
  bio text not null default '',
  habits text not null default ''
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  description text not null,
  city text not null,
  district text not null,
  price bigint not null check (price > 0),
  gender_preference text not null default 'Không yêu cầu',
  move_in text not null default '',
  room_type text not null default 'Ở ghép',
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.users(id) on delete cascade,
  receiver_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint messages_not_self check (sender_id <> receiver_id)
);

create index if not exists listings_search_idx on public.listings(city,district,price);
create index if not exists listings_created_idx on public.listings(created_at desc);
create index if not exists messages_pair_created_idx on public.messages(sender_id,receiver_id,created_at);

-- API accesses tables only from the Express server using the service-role key.
-- Keep RLS enabled and deny anon/authenticated access; service_role bypasses RLS.
alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.messages enable row level security;

-- No policies are intentionally created for anon/authenticated roles.
