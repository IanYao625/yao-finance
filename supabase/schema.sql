-- Yao Finance Supabase schema
-- Run this once in Supabase Dashboard -> SQL Editor.
-- Safe to re-run: tables/indexes/policies/functions are created or replaced idempotently.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  currency text not null default 'TWD',
  monthly_budget numeric(14,2) not null default 45000 check (monthly_budget >= 0),
  salary_gross numeric(14,2) not null default 0 check (salary_gross >= 0),
  salary_deductions numeric(14,2) not null default 0 check (salary_deductions >= 0),
  salary_net numeric(14,2) not null default 0 check (salary_net >= 0),
  payday integer not null default 5 check (payday between 1 and 31),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null default 'other' check (type in ('bank','cash','credit_card','ewallet','transit','investment','other')),
  opening_balance numeric(14,2) not null default 0,
  credit_limit numeric(14,2) check (credit_limit is null or credit_limit >= 0),
  due_day integer check (due_day is null or due_day between 1 and 31),
  archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('income','expense')),
  icon text not null default '',
  color text not null default '#55d6f2',
  archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kind, name)
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('income','expense','transfer')),
  amount numeric(14,2) not null check (amount > 0),
  category_id uuid references public.categories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  to_account_id uuid references public.accounts(id) on delete set null,
  merchant text not null default '',
  note text not null default '',
  occurred_at timestamptz not null default now(),
  status text not null default 'confirmed' check (status in ('confirmed','pending','deleted')),
  source text not null default 'manual' check (source in ('manual','apple_pay','import','recurring','demo')),
  exclude_from_stats boolean not null default false,
  dedupe_key text,
  tags text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (type <> 'transfer' or to_account_id is null or account_id is distinct from to_account_id)
);

create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  type text not null check (type in ('income','expense','transfer')),
  amount numeric(14,2) not null check (amount >= 0),
  category_id uuid references public.categories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  to_account_id uuid references public.accounts(id) on delete set null,
  day_of_month integer not null check (day_of_month between 1 and 31),
  next_due date not null,
  remind_days integer not null default 3 check (remind_days between 0 and 30),
  active boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.merchant_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  merchant_key text not null,
  merchant_label text not null default '',
  category_id uuid references public.categories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, merchant_key)
);

create table if not exists public.shortcut_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'iPhone Apple Pay',
  token_hash text not null unique,
  token_prefix text not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_accounts_user on public.accounts(user_id, sort_order);
create index if not exists idx_categories_user on public.categories(user_id, kind, sort_order);
create index if not exists idx_transactions_user_occurred on public.transactions(user_id, occurred_at desc);
create index if not exists idx_transactions_user_status on public.transactions(user_id, status, occurred_at desc);
create index if not exists idx_transactions_user_dedupe on public.transactions(user_id, dedupe_key) where dedupe_key is not null;
create index if not exists idx_recurring_user_next_due on public.recurring_rules(user_id, active, next_due);
create index if not exists idx_merchant_rules_user_key on public.merchant_rules(user_id, merchant_key);
create index if not exists idx_shortcut_tokens_user on public.shortcut_tokens(user_id, created_at desc);
create index if not exists idx_shortcut_tokens_hash_active on public.shortcut_tokens(token_hash) where revoked_at is null;

alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.merchant_rules enable row level security;
alter table public.shortcut_tokens enable row level security;

-- Own-row policies. The service-role key used by the Edge Function bypasses RLS server-side only.
drop policy if exists "profiles own rows" on public.profiles;
create policy "profiles own rows" on public.profiles
  for all to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "accounts own rows" on public.accounts;
create policy "accounts own rows" on public.accounts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "categories own rows" on public.categories;
create policy "categories own rows" on public.categories
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "transactions own rows" on public.transactions;
create policy "transactions own rows" on public.transactions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "recurring rules own rows" on public.recurring_rules;
create policy "recurring rules own rows" on public.recurring_rules
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "merchant rules own rows" on public.merchant_rules;
create policy "merchant rules own rows" on public.merchant_rules
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Token hashes are never readable through a broad select policy in the app UI;
-- the frontend selects only metadata columns, and this policy still scopes rows to the owner.
drop policy if exists "shortcut tokens own metadata" on public.shortcut_tokens;
create policy "shortcut tokens own metadata" on public.shortcut_tokens
  for select to authenticated
  using (user_id = auth.uid());

-- Table privileges for the Data API. RLS policies above still restrict
-- authenticated users to their own rows; anon gets no table access.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles,
  public.accounts,
  public.categories,
  public.transactions,
  public.recurring_rules,
  public.merchant_rules
to authenticated;
revoke truncate, references, trigger on
  public.profiles,
  public.accounts,
  public.categories,
  public.transactions,
  public.recurring_rules,
  public.merchant_rules,
  public.shortcut_tokens
from authenticated;

-- Prevent authenticated clients from reading token hashes through PostgREST.
revoke select on public.shortcut_tokens from authenticated;
grant select (id, user_id, name, token_prefix, last_used_at, revoked_at, created_at)
  on public.shortcut_tokens to authenticated;

-- No direct insert/update/delete policies for shortcut_tokens:
-- creation/revocation must go through the SECURITY DEFINER RPCs below.

create or replace function public.create_shortcut_token(token_name text default 'iPhone Apple Pay')
returns table(id uuid, name text, token_prefix text, token text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  plain_token text;
  token_hash_value text;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  plain_token := 'yf_' || encode(extensions.gen_random_bytes(32), 'hex');
  token_hash_value := encode(extensions.digest(plain_token, 'sha256'), 'hex');

  insert into public.shortcut_tokens(user_id, name, token_hash, token_prefix)
  values (
    auth.uid(),
    coalesce(nullif(trim(token_name), ''), 'iPhone Apple Pay'),
    token_hash_value,
    left(plain_token, 11)
  )
  returning shortcut_tokens.id into new_id;

  return query select new_id, coalesce(nullif(trim(token_name), ''), 'iPhone Apple Pay'), left(plain_token, 11), plain_token;
end;
$$;

create or replace function public.revoke_shortcut_token(token_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  update public.shortcut_tokens
     set revoked_at = now()
   where id = token_id
     and user_id = auth.uid()
     and revoked_at is null;

  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

revoke all on function public.create_shortcut_token(text) from public;
revoke all on function public.revoke_shortcut_token(uuid) from public;
grant execute on function public.create_shortcut_token(text) to authenticated;
grant execute on function public.revoke_shortcut_token(uuid) to authenticated;

-- Optional realtime for transactions. If this errors because the table is already
-- in the publication, it is safe to ignore that specific error.
do $$
begin
  alter publication supabase_realtime add table public.transactions;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
