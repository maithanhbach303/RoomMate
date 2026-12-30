-- =====================================================================
-- RoomMate Migration Script: Real-time Chat (Conversations & Read Receipts)
-- Safe & idempotent: preserves ALL existing users, profiles, listings,
-- favorites, and messages. Does NOT drop or recreate existing tables.
-- Run manually in Supabase Dashboard -> SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Conversations table (one unique private conversation per pair of users)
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

-- 2. Conversation participants table (membership + read pointer)
create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  last_read_message_id uuid,
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- 3. Extend existing public.messages table (non-destructive)
alter table public.messages
  add column if not exists conversation_id uuid,
  add column if not exists status text not null default 'SENT',
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz,
  add column if not exists client_temp_id text;

-- Add foreign key for messages.conversation_id -> conversations(id)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_conversation_id_fkey'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_conversation_id_fkey
      foreign key (conversation_id) references public.conversations(id) on delete cascade;
  end if;
end $$;

-- Add status check constraint
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_status_check'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_status_check
      check (status in ('SENT', 'DELIVERED', 'READ'));
  end if;
end $$;

-- 4. Backfill conversations & participants from any existing legacy messages
insert into public.conversations (user_a_id, user_b_id, created_at, updated_at)
select
  least(m.sender_id, m.receiver_id) as user_a_id,
  greatest(m.sender_id, m.receiver_id) as user_b_id,
  min(m.created_at) as created_at,
  max(m.created_at) as updated_at
from public.messages m
where m.sender_id <> m.receiver_id
group by least(m.sender_id, m.receiver_id), greatest(m.sender_id, m.receiver_id)
on conflict (user_a_id, user_b_id) do nothing;

insert into public.conversation_participants (conversation_id, user_id, joined_at)
select c.id, c.user_a_id, c.created_at from public.conversations c
union all
select c.id, c.user_b_id, c.created_at from public.conversations c
on conflict (conversation_id, user_id) do nothing;

update public.messages m
set conversation_id = c.id
from public.conversations c
where m.conversation_id is null
  and c.user_a_id = least(m.sender_id, m.receiver_id)
  and c.user_b_id = greatest(m.sender_id, m.receiver_id);

-- Backfill last message summary on conversations
with latest as (
  select distinct on (conversation_id)
    conversation_id,
    id,
    body,
    sender_id,
    created_at
  from public.messages
  where conversation_id is not null
  order by conversation_id, created_at desc, id desc
)
update public.conversations c
set
  last_message_id = l.id,
  last_message_body = l.body,
  last_message_sender_id = l.sender_id,
  last_message_at = l.created_at,
  updated_at = greatest(c.updated_at, l.created_at)
from latest l
where c.id = l.conversation_id
  and (c.last_message_at is null or l.created_at >= c.last_message_at);

-- 5. Add FK for conversations.last_message_id after backfill
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_last_message_id_fkey'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_last_message_id_fkey
      foreign key (last_message_id) references public.messages(id) on delete set null;
  end if;
end $$;

-- 6. Transaction-safe RPC to get or create a canonical 1-on-1 conversation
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

-- 7. Indexes for fast history, inbox sorting, unread counts, and idempotency
create index if not exists conversations_last_msg_idx
  on public.conversations(last_message_at desc nulls last, updated_at desc);

create index if not exists conversations_user_a_idx
  on public.conversations(user_a_id);

create index if not exists conversations_user_b_idx
  on public.conversations(user_b_id);

create index if not exists conversation_participants_user_idx
  on public.conversation_participants(user_id, conversation_id);

create index if not exists messages_conv_created_idx
  on public.messages(conversation_id, created_at desc);

create index if not exists messages_unread_idx
  on public.messages(conversation_id, receiver_id, status)
  where status <> 'READ';

create unique index if not exists messages_sender_client_temp_uidx
  on public.messages(sender_id, client_temp_id)
  where client_temp_id is not null;

-- 8. Keep RLS enabled with NO public policies (Express service-role only)
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;

-- 9. Quick verification output
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('conversations', 'conversation_participants', 'messages')
order by table_name;
