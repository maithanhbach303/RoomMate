-- RoomMate schema for Supabase (PostgreSQL) — Landlord Listing Management (URL Images)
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

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.users(id) on delete cascade,
  receiver_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint messages_not_self check (sender_id <> receiver_id)
);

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

create index if not exists listings_search_idx on public.listings(city, district, price);
create index if not exists listings_created_idx on public.listings(created_at desc);
create index if not exists listings_status_created_idx on public.listings(status, created_at desc);
create index if not exists listings_landlord_status_idx on public.listings(landlord_id, status, created_at desc);
create index if not exists listings_province_district_price_idx on public.listings(province, district, price);
create index if not exists listings_property_type_idx on public.listings(property_type);
create index if not exists favorites_user_idx on public.favorites(user_id, created_at desc);
create index if not exists messages_pair_created_idx on public.messages(sender_id, receiver_id, created_at);
create index if not exists messages_receiver_created_idx on public.messages(receiver_id, created_at desc);

-- API accesses tables only from the Express server using the service-role key.
-- Keep RLS enabled and deny anon/authenticated access; service_role bypasses RLS.
alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.favorites enable row level security;
alter table public.messages enable row level security;

-- No policies are intentionally created for anon/authenticated roles.
