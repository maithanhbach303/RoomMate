-- =====================================================================
-- RoomMate Migration Script: Landlord Room Rental Listing Management
-- Lưu ảnh trực tiếp bằng URL (JSONB) — KHÔNG cần tạo Supabase Storage bucket
-- An toàn khi chạy nhiều lần (idempotent). Không làm mất dữ liệu cũ.
-- Cách dùng: Mở Supabase Dashboard -> SQL Editor -> dán toàn bộ file này -> Run
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Gỡ ràng buộc cũ (price > 0) nếu có để bản nháp (DRAFT) có thể lưu price = 0
do $$
declare
  c_name text;
begin
  for c_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'listings'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%price > 0%'
      and con.conname <> 'listings_price_active_check'
  loop
    execute format('alter table public.listings drop constraint %I', c_name);
  end loop;
end $$;

-- 2. Bổ sung các cột mới vào bảng public.listings (giữ nguyên dữ liệu cũ)
alter table public.listings
  add column if not exists landlord_id uuid,
  add column if not exists property_type text not null default 'Phòng trọ',
  add column if not exists deposit numeric(14, 0) not null default 0,
  add column if not exists area numeric(8, 2),
  add column if not exists bedrooms integer not null default 1,
  add column if not exists bathrooms integer not null default 1,
  add column if not exists max_occupants integer not null default 1,
  add column if not exists furnished text not null default 'Nội thất cơ bản',
  add column if not exists province text,
  add column if not exists ward text not null default '',
  add column if not exists address text not null default '',
  add column if not exists location_note text not null default '',
  add column if not exists electricity_price numeric(12, 0) not null default 0,
  add column if not exists water_price numeric(12, 0) not null default 0,
  add column if not exists internet_fee numeric(12, 0) not null default 0,
  add column if not exists service_fee numeric(12, 0) not null default 0,
  add column if not exists other_fees text not null default '',
  add column if not exists payment_cycle text not null default 'Hàng tháng',
  add column if not exists amenities jsonb not null default '[]'::jsonb,
  -- Mảng JSONB lưu URL ảnh: [{"id":"...","url":"https://...","is_cover":true,"name":""}]
  add column if not exists images jsonb not null default '[]'::jsonb,
  add column if not exists contact_name text not null default '',
  add column if not exists contact_phone text not null default '',
  add column if not exists contact_methods jsonb not null default '["roommate","phone"]'::jsonb,
  add column if not exists status text not null default 'ACTIVE',
  add column if not exists views_count integer not null default 0,
  add column if not exists updated_at timestamptz not null default now();

-- Chuyển kiểu cột price từ bigint sang numeric(14,0) nếu cần (không mất dữ liệu)
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'listings'
      and column_name = 'price'
      and data_type <> 'numeric'
  ) then
    alter table public.listings alter column price type numeric(14, 0) using price::numeric(14, 0);
  end if;
end $$;

-- 3. Đồng bộ dữ liệu cũ sang các cột mới
update public.listings
set landlord_id = user_id
where landlord_id is null;

update public.listings
set province = city
where province is null or province = '';

update public.listings
set property_type = case
  when room_type in ('Phòng trọ', 'Căn hộ mini', 'Căn hộ', 'Nhà nguyên căn', 'Ký túc xá') then room_type
  when room_type ilike '%căn hộ%' then 'Căn hộ'
  when room_type ilike '%nhà nguyên căn%' then 'Nhà nguyên căn'
  when room_type ilike '%ký túc%' then 'Ký túc xá'
  else 'Phòng trọ'
end
where property_type is null or property_type = '';

update public.listings l
set contact_name = u.name
from public.users u
where l.landlord_id = u.id
  and (l.contact_name is null or l.contact_name = '');

update public.listings
set updated_at = created_at
where updated_at is null;

-- Thiết lập NOT NULL & DEFAULT sau khi backfill
alter table public.listings
  alter column landlord_id set not null,
  alter column province set not null,
  alter column province set default '',
  alter column price set default 0;

-- 4. Khóa ngoại landlord_id -> public.users(id)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'listings_landlord_id_fkey'
      and conrelid = 'public.listings'::regclass
  ) then
    alter table public.listings
      add constraint listings_landlord_id_fkey
      foreign key (landlord_id) references public.users(id) on delete cascade;
  end if;
end $$;

-- 5. Ràng buộc dữ liệu (check constraints)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'listings_price_non_negative_check') then
    alter table public.listings add constraint listings_price_non_negative_check check (price >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_price_active_check') then
    alter table public.listings add constraint listings_price_active_check check (status <> 'ACTIVE' or price > 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_deposit_check') then
    alter table public.listings add constraint listings_deposit_check check (deposit >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_area_check') then
    alter table public.listings add constraint listings_area_check check (area is null or area > 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_bedrooms_check') then
    alter table public.listings add constraint listings_bedrooms_check check (bedrooms >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_bathrooms_check') then
    alter table public.listings add constraint listings_bathrooms_check check (bathrooms >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_max_occupants_check') then
    alter table public.listings add constraint listings_max_occupants_check check (max_occupants >= 1);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_fees_check') then
    alter table public.listings add constraint listings_fees_check check (
      electricity_price >= 0
      and water_price >= 0
      and internet_fee >= 0
      and service_fee >= 0
    );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_views_count_check') then
    alter table public.listings add constraint listings_views_count_check check (views_count >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_status_check') then
    alter table public.listings add constraint listings_status_check check (
      status in ('DRAFT', 'PENDING', 'ACTIVE', 'REJECTED', 'HIDDEN', 'RENTED')
    );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_furnished_check') then
    alter table public.listings add constraint listings_furnished_check check (
      furnished in ('Có nội thất', 'Không nội thất', 'Nội thất cơ bản')
    );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_property_type_check') then
    alter table public.listings add constraint listings_property_type_check check (
      property_type in ('Phòng trọ', 'Căn hộ mini', 'Căn hộ', 'Nhà nguyên căn', 'Ký túc xá')
    );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_images_array_check') then
    alter table public.listings add constraint listings_images_array_check check (jsonb_typeof(images) = 'array');
  end if;

  if not exists (select 1 from pg_constraint where conname = 'listings_amenities_array_check') then
    alter table public.listings add constraint listings_amenities_array_check check (jsonb_typeof(amenities) = 'array');
  end if;
end $$;

-- 6. Trigger tự động cập nhật updated_at & đồng bộ user_id/landlord_id, city/province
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

-- 7. RPC tăng lượt xem nguyên tử (chỉ Express service_role được gọi)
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

-- 8. Bảng favorites (lưu tin yêu thích của người thuê)
create table if not exists public.favorites (
  user_id uuid not null references public.users(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- 9. Indexes tối ưu tìm kiếm & lọc
create index if not exists listings_status_created_idx on public.listings(status, created_at desc);
create index if not exists listings_landlord_status_idx on public.listings(landlord_id, status, created_at desc);
create index if not exists listings_province_district_price_idx on public.listings(province, district, price);
create index if not exists listings_property_type_idx on public.listings(property_type);
create index if not exists favorites_user_idx on public.favorites(user_id, created_at desc);
create index if not exists messages_receiver_created_idx on public.messages(receiver_id, created_at desc);

-- 10. Giữ RLS bật trên tất cả các bảng (Express API dùng service_role ở backend)
-- Không tạo public policy cho anon/authenticated.
alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.favorites enable row level security;
alter table public.messages enable row level security;

-- 11. Kiểm tra nhanh kết quả cập nhật cột bảng listings
select
  column_name,
  data_type,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'listings'
order by ordinal_position;
