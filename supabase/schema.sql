-- RoomMate schema for Supabase (PostgreSQL) — Landlord Listing Management (URL Images)
create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  phone_number text check (phone_number is null or phone_number ~ '^\+[1-9][0-9]{7,14}$'),
  phone_verified boolean not null default false,
  phone_verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint users_phone_verified_requires_number_check check (not phone_verified or phone_number is not null)
);

create table if not exists public.phone_verification_sessions (
  id uuid primary key default gen_random_uuid(),
  phone_number text not null check (phone_number ~ '^\+[1-9][0-9]{7,14}$'),
  purpose text not null check (purpose in ('register', 'update_phone')),
  user_id uuid references public.users(id) on delete cascade,
  status text not null default 'PENDING' check (status in ('PENDING', 'VERIFIED', 'EXPIRED', 'LOCKED', 'CONSUMED')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts >= 1),
  resend_count integer not null default 0 check (resend_count >= 0),
  last_sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip_address text not null default '',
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
  landlord_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  description text not null,
  property_type text not null default 'Phòng trọ' check (
    property_type in ('Phòng trọ', 'Căn hộ mini', 'Căn hộ', 'Nhà nguyên căn', 'Ký túc xá')
  ),
  price numeric(14, 0) not null default 0 check (price >= 0),
  deposit numeric(14, 0) not null default 0 check (deposit >= 0),
  area numeric(8, 2) check (area is null or area > 0),
  bedrooms integer not null default 1 check (bedrooms >= 0),
  bathrooms integer not null default 1 check (bathrooms >= 0),
  max_occupants integer not null default 1 check (max_occupants >= 1),
  furnished text not null default 'Nội thất cơ bản' check (
    furnished in ('Có nội thất', 'Không nội thất', 'Nội thất cơ bản')
  ),
  city text not null default '',
  province text not null default '',
  district text not null default '',
  ward text not null default '',
  address text not null default '',
  location_note text not null default '',
  electricity_price numeric(12, 0) not null default 0 check (electricity_price >= 0),
  water_price numeric(12, 0) not null default 0 check (water_price >= 0),
  internet_fee numeric(12, 0) not null default 0 check (internet_fee >= 0),
  service_fee numeric(12, 0) not null default 0 check (service_fee >= 0),
  other_fees text not null default '',
  payment_cycle text not null default 'Hàng tháng',
  amenities jsonb not null default '[]'::jsonb check (jsonb_typeof(amenities) = 'array'),
  -- Mảng JSONB lưu URL ảnh: [{"id":"...","url":"https://...","is_cover":true,"name":""}]
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array'),
  contact_name text not null default '',
  contact_phone text not null default '',
  contact_methods jsonb not null default '["roommate","phone"]'::jsonb,
  status text not null default 'ACTIVE' check (
    status in ('DRAFT', 'PENDING', 'ACTIVE', 'REJECTED', 'HIDDEN', 'RENTED')
  ),
  views_count integer not null default 0 check (views_count >= 0),
  gender_preference text not null default 'Không yêu cầu',
  move_in text not null default '',
  room_type text not null default 'Phòng trọ',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint listings_price_active_check check (status <> 'ACTIVE' or price > 0)
);

create table if not exists public.favorites (
  user_id uuid not null references public.users(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a_id uuid not null references public.users(id) on delete cascade,
  user_b_id uuid not null references public.users(id) on delete cascade,
  last_message_id uuid,
  last_message_body text not null default '',
  last_message_sender_id uuid references public.users(id) on delete set null,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversations_ordered_pair check (user_a_id < user_b_id),
  constraint conversations_unique_pair unique (user_a_id, user_b_id)
);

create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  last_read_message_id uuid,
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.users(id) on delete cascade,
  receiver_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  status text not null default 'SENT' check (status in ('SENT', 'DELIVERED', 'READ')),
  delivered_at timestamptz,
  read_at timestamptz,
  client_temp_id text,
  created_at timestamptz not null default now(),
  constraint messages_not_self check (sender_id <> receiver_id)
);

create or replace function public.get_or_create_conversation(user_one uuid, user_two uuid)
returns public.conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  first_id uuid;
  second_id uuid;
  conv public.conversations;
begin
  if user_one is null or user_two is null then
    raise exception 'Both participant IDs are required';
  end if;
  if user_one = user_two then
    raise exception 'Cannot create a conversation with yourself';
  end if;
  if user_one < user_two then
    first_id := user_one;
    second_id := user_two;
  else
    first_id := user_two;
    second_id := user_one;
  end if;
  insert into public.conversations (user_a_id, user_b_id)
  values (first_id, second_id)
  on conflict (user_a_id, user_b_id) do update
    set updated_at = public.conversations.updated_at
  returning * into conv;
  insert into public.conversation_participants (conversation_id, user_id)
  values (conv.id, first_id), (conv.id, second_id)
  on conflict (conversation_id, user_id) do nothing;
  return conv;
end;
$$;

revoke all on function public.get_or_create_conversation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_or_create_conversation(uuid, uuid) to service_role;

create or replace function public.set_listings_metadata()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.landlord_id is null and new.user_id is not null then
    new.landlord_id := new.user_id;
  elsif new.user_id is null and new.landlord_id is not null then
    new.user_id := new.landlord_id;
  end if;

  if (new.province is null or new.province = '') and new.city is not null then
    new.province := new.city;
  elsif (new.city is null or new.city = '') and new.province is not null then
    new.city := new.province;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_listings_metadata on public.listings;
create trigger trg_listings_metadata
before insert or update on public.listings
for each row execute function public.set_listings_metadata();

create or replace function public.increment_listing_views(target_listing_id uuid)
returns integer
language sql
security definer
set search_path = public
as $$
  update public.listings
  set views_count = views_count + 1
  where id = target_listing_id
  returning views_count;
$$;

revoke all on function public.increment_listing_views(uuid) from public, anon, authenticated;
grant execute on function public.increment_listing_views(uuid) to service_role;

create unique index if not exists users_phone_number_uidx on public.users(phone_number) where phone_number is not null;
create index if not exists phone_verif_phone_purpose_idx on public.phone_verification_sessions(phone_number, purpose, created_at desc);
create index if not exists phone_verif_user_idx on public.phone_verification_sessions(user_id, created_at desc);
create index if not exists phone_verif_expires_idx on public.phone_verification_sessions(expires_at);
create index if not exists listings_search_idx on public.listings(city, district, price);
create index if not exists listings_created_idx on public.listings(created_at desc);
create index if not exists listings_status_created_idx on public.listings(status, created_at desc);
create index if not exists listings_landlord_status_idx on public.listings(landlord_id, status, created_at desc);
create index if not exists listings_province_district_price_idx on public.listings(province, district, price);
create index if not exists listings_property_type_idx on public.listings(property_type);
create index if not exists favorites_user_idx on public.favorites(user_id, created_at desc);
create index if not exists conversations_last_msg_idx on public.conversations(last_message_at desc nulls last, updated_at desc);
create index if not exists conversation_participants_user_idx on public.conversation_participants(user_id, conversation_id);
create index if not exists messages_conv_created_idx on public.messages(conversation_id, created_at desc);
create index if not exists messages_unread_idx on public.messages(conversation_id, receiver_id, status) where status <> 'READ';
create unique index if not exists messages_sender_client_temp_uidx on public.messages(sender_id, client_temp_id) where client_temp_id is not null;
create index if not exists messages_pair_created_idx on public.messages(sender_id, receiver_id, created_at);
create index if not exists messages_receiver_created_idx on public.messages(receiver_id, created_at desc);

-- API accesses tables only from the Express server using the service-role key.
-- Keep RLS enabled and deny anon/authenticated access; service_role bypasses RLS.
alter table public.users enable row level security;
alter table public.phone_verification_sessions enable row level security;
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.favorites enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;

-- No policies are intentionally created for anon/authenticated roles.
