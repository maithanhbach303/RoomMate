-- =====================================================================
-- RoomMate Migration Script: Email OTP Verification (Nodemailer + Gmail SMTP)
-- Safe & idempotent: preserves ALL existing users and data.
-- Existing accounts remain email_verified = false until verified via OTP.
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Extend public.users with email verification columns (non-destructive)
alter table public.users
  add column if not exists email_verified boolean not null default false,
  add column if not exists email_verified_at timestamptz;

-- 2. Email OTP verification session metadata table
--    NOTE: Plaintext OTP codes are NEVER stored — only salted HMAC-SHA256 hashes.
create table if not exists public.email_verification_sessions (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 254),
  purpose text not null check (purpose in ('register', 'verify_email')),
  user_id uuid references public.users(id) on delete cascade,
  otp_hash text not null,
  otp_salt text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'VERIFIED', 'EXPIRED', 'LOCKED', 'CONSUMED')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts >= 1),
  resend_count integer not null default 0 check (resend_count >= 0),
  last_sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip_address text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists email_verif_email_purpose_idx
  on public.email_verification_sessions(email, purpose, created_at desc);

create index if not exists email_verif_user_idx
  on public.email_verification_sessions(user_id, created_at desc);

create index if not exists email_verif_expires_idx
  on public.email_verification_sessions(expires_at);

-- 3. Keep RLS enabled with NO public policies (Express service-role only)
alter table public.users enable row level security;
alter table public.email_verification_sessions enable row level security;

-- 4. Verify resulting columns
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'users'
  and column_name in ('id', 'name', 'email', 'email_verified', 'email_verified_at')
order by ordinal_position;
