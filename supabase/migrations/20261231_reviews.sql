-- =====================================================================
-- RoomMate Migration Script: Room Reviews & Ratings
-- Safe & idempotent: preserves ALL existing data.
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Reviews table (one review per user per listing)
create table if not exists public.listing_reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  reviewer_id uuid not null references public.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  content text not null default '' check (char_length(content) <= 2000),
  status text not null default 'visible' check (status in ('visible', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint listing_reviews_unique_user_listing unique (listing_id, reviewer_id)
);

-- 2. Review images (up to 5 per review, enforced at backend)
create table if not exists public.review_images (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.listing_reviews(id) on delete cascade,
  image_url text not null,
  public_id text,
  created_at timestamptz not null default now()
);

-- 3. Landlord replies (one reply per review)
create table if not exists public.review_replies (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.listing_reviews(id) on delete cascade,
  landlord_id uuid not null references public.users(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint review_replies_unique_review unique (review_id)
);

-- 4. Review reports (one report per user per review)
create table if not exists public.review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.listing_reviews(id) on delete cascade,
  reporter_id uuid not null references public.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  constraint review_reports_unique_user_review unique (review_id, reporter_id)
);

-- Auto-update updated_at trigger
create or replace function public.set_reviews_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_listing_reviews_updated_at on public.listing_reviews;
create trigger trg_listing_reviews_updated_at
before update on public.listing_reviews
for each row execute function public.set_reviews_updated_at();

drop trigger if exists trg_review_replies_updated_at on public.review_replies;
create trigger trg_review_replies_updated_at
before update on public.review_replies
for each row execute function public.set_reviews_updated_at();

-- Indexes
create index if not exists listing_reviews_listing_idx
  on public.listing_reviews(listing_id, status, created_at desc);

create index if not exists listing_reviews_reviewer_idx
  on public.listing_reviews(reviewer_id, created_at desc);

create index if not exists review_images_review_idx
  on public.review_images(review_id);

create index if not exists review_replies_review_idx
  on public.review_replies(review_id);

create index if not exists review_reports_review_idx
  on public.review_reports(review_id, status);

-- Keep RLS enabled with NO public policies (Express service-role only)
alter table public.listing_reviews enable row level security;
alter table public.review_images enable row level security;
alter table public.review_replies enable row level security;
alter table public.review_reports enable row level security;

-- Verify created tables
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('listing_reviews', 'review_images', 'review_replies', 'review_reports')
order by table_name;
