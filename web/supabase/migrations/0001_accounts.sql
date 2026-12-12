-- Ariosifi accounts + Plus. Run once in the Supabase SQL editor (or `supabase db push`).

-- One row per account, created automatically at sign-up.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  -- When this account's 7 days of full use began (earliest across its devices). Only ever moves earlier.
  trial_started_at timestamptz,
  created_at timestamptz not null default now()
);

-- Written only by the RevenueCat webhook (service role). The app reads its own row.
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  entitlement text not null default 'plus',
  active boolean not null default false,
  will_renew boolean not null default false,
  product_id text,
  store text,
  period_type text,
  expires_at timestamptz,
  last_event text,
  sandbox boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;

create policy "read own profile" on public.profiles for select using (auth.uid() = id);
create policy "update own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "read own subscription" on public.subscriptions for select using (auth.uid() = user_id);

-- People may only move their trial start earlier (never reset it), and may not change anything else.
create or replace function public.profiles_guard() returns trigger language plpgsql as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  if old.trial_started_at is not null and (new.trial_started_at is null or new.trial_started_at > old.trial_started_at) then
    new.trial_started_at := old.trial_started_at;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- New account → profile row.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
