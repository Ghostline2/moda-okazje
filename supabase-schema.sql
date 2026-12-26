-- GHOSTLINE: prywatne ulubione i prywatne kody użytkownika.
-- Uruchom cały plik w Supabase -> SQL Editor.
create table if not exists public.user_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, product_key)
);

create table if not exists public.user_coupons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store_name text not null check (char_length(store_name) between 1 and 100),
  code text not null check (char_length(code) between 1 and 100),
  description text not null default '' check (char_length(description) <= 500),
  expires_at date,
  created_at timestamptz not null default now()
);

alter table public.user_favorites enable row level security;
alter table public.user_coupons enable row level security;

drop policy if exists "Użytkownik widzi swoje ulubione" on public.user_favorites;
create policy "Użytkownik widzi swoje ulubione" on public.user_favorites
for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Użytkownik dodaje swoje ulubione" on public.user_favorites;
create policy "Użytkownik dodaje swoje ulubione" on public.user_favorites
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Użytkownik usuwa swoje ulubione" on public.user_favorites;
create policy "Użytkownik usuwa swoje ulubione" on public.user_favorites
for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Użytkownik widzi swoje kody" on public.user_coupons;
create policy "Użytkownik widzi swoje kody" on public.user_coupons
for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Użytkownik dodaje swoje kody" on public.user_coupons;
create policy "Użytkownik dodaje swoje kody" on public.user_coupons
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Użytkownik edytuje swoje kody" on public.user_coupons;
create policy "Użytkownik edytuje swoje kody" on public.user_coupons
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Użytkownik usuwa swoje kody" on public.user_coupons;
create policy "Użytkownik usuwa swoje kody" on public.user_coupons
for delete to authenticated using (auth.uid() = user_id);

revoke all on public.user_favorites from anon;
revoke all on public.user_coupons from anon;
grant select, insert, delete on public.user_favorites to authenticated;
grant select, insert, update, delete on public.user_coupons to authenticated;
