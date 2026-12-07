-- PlayHanja only. Operators grant/revoke after verifying a Littly receipt.
create table hanja.ad_access_orders (
  provider_order_id text primary key check (provider_order_id ~ '^[0-9]{10,24}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  paid_at timestamptz not null,
  valid_until timestamptz not null check (valid_until > paid_at),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index ad_access_orders_lookup_idx on hanja.ad_access_orders (user_id, valid_until desc) where revoked_at is null;
alter table hanja.ad_access_orders enable row level security;
revoke all on table hanja.ad_access_orders from public, anon, authenticated;
grant select (user_id, valid_until) on table hanja.ad_access_orders to authenticated;
create policy read_own_active_ad_access on hanja.ad_access_orders
  for select to authenticated
  using (user_id=(select auth.uid()) and revoked_at is null and paid_at<=now() and valid_until>now());
