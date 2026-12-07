begin;

create table hanja.ad_refund_requests (
  provider_order_id text primary key references hanja.ad_access_orders(provider_order_id) on delete cascade,
  requested_at timestamptz not null default now()
);

alter table hanja.ad_refund_requests enable row level security;
revoke all on table hanja.ad_refund_requests from public, anon, authenticated;

-- The browser cannot supply an order ID or change a payment or entitlement.
create function hanja.ad_refund_request(p_submit boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_order text;
begin
  if v_user is null then return 'unavailable'; end if;
  select a.provider_order_id into v_order
  from hanja.ad_access_orders a
  where a.user_id = v_user and a.revoked_at is null and a.valid_until > now()
  order by a.valid_until desc, a.paid_at desc, a.provider_order_id desc
  limit 1;
  if v_order is null then return 'unavailable'; end if;

  if p_submit is true then
    insert into hanja.ad_refund_requests (provider_order_id) values (v_order)
    on conflict (provider_order_id) do nothing;
  end if;
  if exists (select 1 from hanja.ad_refund_requests r where r.provider_order_id = v_order) then
    return 'requested';
  end if;
  return 'eligible';
end;
$$;

create function hanja.ad_refund_admin_list()
returns table (order_number text, requested_at timestamptz, processed boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from auth.users u
    where u.id = auth.uid() and lower(u.email) = 'phiskim@gmail.com'
      and u.email_confirmed_at is not null
  ) then
    raise exception 'Refund inbox access denied' using errcode = '42501';
  end if;
  return query
  select r.provider_order_id, r.requested_at, a.revoked_at is not null
  from hanja.ad_refund_requests r
  join hanja.ad_access_orders a using (provider_order_id)
  order by (a.revoked_at is not null), r.requested_at desc
  limit 100;
end;
$$;

revoke all on function hanja.ad_refund_request(boolean) from public, anon, authenticated;
revoke all on function hanja.ad_refund_admin_list() from public, anon, authenticated;
grant execute on function hanja.ad_refund_request(boolean) to authenticated;
grant execute on function hanja.ad_refund_admin_list() to authenticated;

commit;
