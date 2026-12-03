-- ════════════════════════════════════════════════════════════
--  PulseCart — Supabase schema (accounts + order history)
--  Run this ONCE in Supabase SQL Editor. Free tier is fine.
--  Safe to re-run.
-- ════════════════════════════════════════════════════════════

-- 1. PROFILES: one row per user (customer details only, no passwords here)
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null default '',
  phone      text not null default '',
  created_at timestamptz not null default now()
);

-- 2. ORDERS: order history. Customers only ever see their own rows.
create table if not exists public.orders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  reference   text,
  gateway     text,
  total_zar   numeric(10,2) not null default 0,
  status      text not null default 'pending',
  items_json  jsonb not null default '[]'::jsonb
);

-- 3. Auto-create a profile when someone registers
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'phone', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. Indexes
create index if not exists orders_user_idx on public.orders (user_id, created_at desc);

-- ════════════════════════════════════════════════════════════
--  ROW LEVEL SECURITY — this is what protects customers
-- ════════════════════════════════════════════════════════════
alter table public.profiles enable row level security;
alter table public.orders   enable row level security;

-- profiles: a user can only read and edit their OWN row
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);

-- orders: a user can only read their OWN orders and cannot change status/payment
drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own" on public.orders for select
  using (auth.uid() = user_id);

-- Customers cannot insert/update/delete orders from the browser;
-- the Worker writes orders with the service key (server-side only).
-- No write policies for anon/authenticated on orders.

-- 5. Grants (RLS still restricts every row)
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.orders to authenticated;
