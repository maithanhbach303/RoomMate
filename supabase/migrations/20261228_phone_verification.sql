-- =====================================================================
-- RoomMate Migration Script: Phone Number Verification (SMS OTP / Twilio Verify)
-- Safe & idempotent: preserves ALL existing users and data.
-- Existing accounts remain phone_verified = false until verified via SMS OTP.
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Extend public.users with phone verification columns (non-destructive)
alter table public.users
  add column if not exists phone_number text,
  add column if not exists phone_verified boolean not null default false,
  add column if not exists phone_verified_at timestamptz;

-- 2. Constraints ensuring E.164 format and integrity (no verified flag without phone)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'users_phone_e164_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_phone_e164_check
      check (phone_number is null or phone_number ~ '^\+[1-9][0-9]{7,14}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'users_phone_verified_requires_number_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_phone_verified_requires_number_check
      check (not phone_verified or phone_number is not null);
  end if;
end $$;

-- 3. Unique index preventing multiple accounts from using/verifying the same phone number
create unique index if not exists users_phone_number_uidx
  on public.users(phone_number)
  where phone_number is not null;

-- 4. Phone verification session metadata table
--    NOTE: Plaintext OTP codes are NEVER stored here (Twilio Verify manages OTP codes).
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

create index if not exists phone_verif_phone_purpose_idx
  on public.phone_verification_sessions(phone_number, purpose, created_at desc);

create index if not exists phone_verif_user_idx
  on public.phone_verification_sessions(user_id, created_at desc);

create index if not exists phone_verif_expires_idx
  on public.phone_verification_sessions(expires_at);

-- 5. Keep RLS enabled with NO public policies (Express service-role only)
alter table public.users enable row level security;
alter table public.phone_verification_sessions enable row level security;

-- 6. Verify resulting columns
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'users'
  and column_name in ('id', 'name', 'email', 'phone_number', 'phone_verified', 'phone_verified_at')
order by ordinal_position;
