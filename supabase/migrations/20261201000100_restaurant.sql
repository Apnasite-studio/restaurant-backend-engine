create schema if not exists engine;
revoke all on schema engine from public;

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120)
);
create table public.outlets (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants,
  name text not null check (length(trim(name)) between 1 and 120),
  kitchen_enabled boolean not null default true,
  unique (id, restaurant_id)
);
create table public.staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants,
  outlet_id uuid,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner','manager','cashier','kitchen')),
  check ((role = 'owner') = (outlet_id is null)),
  foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id),
  unique nulls not distinct (restaurant_id, outlet_id, user_id, role)
);
create table public.menu (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references public.outlets,
  name text not null check (length(trim(name)) between 1 and 120),
  price_paise integer not null check (price_paise between 1 and 100000000),
  available boolean not null default true,
  unique (outlet_id, name)
);
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references public.outlets,
  key uuid not null,
  items jsonb not null,
  lines jsonb not null,
  subtotal_paise bigint not null check (subtotal_paise > 0),
  status text not null default 'new' check (status in ('new','preparing','ready','completed')),
  created_at timestamptz not null default now(),
  unique (outlet_id, key)
);
create table public.tenders (
  order_id uuid primary key references public.orders,
  kind text not null check (kind in ('cash','card','upi')),
  amount_paise bigint not null check (amount_paise > 0),
  recorded_at timestamptz not null default now()
);
create table public.billing_profiles (
  outlet_id uuid primary key references public.outlets,
  merchant_name text not null check (length(trim(merchant_name)) between 1 and 120),
  address text not null check (length(trim(address)) between 1 and 500),
  state_code text not null check (state_code ~ '^[0-9]{2}$'),
  gstin text not null check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' and left(gstin,2) = state_code),
  sac text not null check (sac ~ '^[0-9]{6}$'),
  tax_bps integer not null check (tax_bps between 2 and 10000 and tax_bps % 2 = 0),
  invoice_series text not null check (invoice_series ~ '^[A-Z0-9]{1,4}$'),
  credit_series text not null check (credit_series ~ '^[A-Z0-9]{1,4}$' and invoice_series <> credit_series),
  review_reference text not null check (length(trim(review_reference)) between 1 and 240),
  live_enabled boolean not null default false
);
create table engine.series (
  gstin text not null,
  financial_year integer not null,
  series text not null,
  last_number integer not null check (last_number between 1 and 999999),
  primary key (gstin, financial_year, series)
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders,
  kind text not null check (kind in ('demo_receipt','demo_correction','tax_invoice','credit_note')),
  number text not null,
  original_id uuid references public.documents,
  snapshot jsonb not null,
  issued_at timestamptz not null,
  check ((kind in ('demo_correction','credit_note')) = (original_id is not null)),
  unique (order_id, kind),
  unique (original_id)
);
create table public.audit_events (
  id bigint generated always as identity primary key,
  outlet_id uuid not null references public.outlets,
  actor_id uuid not null,
  action text not null,
  subject_id uuid not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
revoke all on sequence public.audit_events_id_seq from public, anon, authenticated;
create index staff_user on public.staff(user_id, restaurant_id, outlet_id);
create index orders_queue on public.orders(outlet_id, status, created_at desc);

do $$
declare tab text;
begin
  foreach tab in array array['restaurants','outlets','staff','menu','orders','tenders','billing_profiles','documents','audit_events']
  loop
    execute format('alter table public.%I enable row level security', tab);
    execute format('revoke all on public.%I from public, anon, authenticated', tab);
  end loop;
end;
$$;

create function engine.has_role(p_outlet uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.outlets o on o.restaurant_id = s.restaurant_id
    where o.id = p_outlet and s.user_id = auth.uid() and s.role = any(p_roles)
      and (s.outlet_id = o.id or s.role = 'owner')
  )
$$;
revoke execute on function engine.has_role(uuid,text[]) from public;
grant usage on schema engine to authenticated;
grant execute on function engine.has_role(uuid,text[]) to authenticated;

grant select on public.outlets, public.menu to authenticated;
create policy assigned_outlets on public.outlets for select to authenticated
using (engine.has_role(id,array['owner','manager','cashier','kitchen']));
create policy assigned_menu on public.menu for select to authenticated
using (engine.has_role(outlet_id,array['owner','manager','cashier']));

create function engine.require_role(p_outlet uuid, p_roles text[])
returns void language plpgsql set search_path = '' as $$
begin
  if not engine.has_role(p_outlet,p_roles) then
    raise sqlstate 'PT403' using message = 'You do not have access to this outlet or action';
  end if;
end;
$$;

create function engine.audit(p_outlet uuid, p_action text, p_subject uuid, p_detail jsonb default '{}')
returns void language sql set search_path = '' as $$
  insert into public.audit_events(outlet_id,actor_id,action,subject_id,detail)
  values(p_outlet,auth.uid(),p_action,p_subject,p_detail)
$$;

create function engine.next_number(p_gstin text,p_series text,p_date date)
returns text language plpgsql set search_path = '' as $$
declare
  fy integer := extract(year from p_date)::integer - (extract(month from p_date) < 4)::integer;
  seq integer;
begin
  insert into engine.series as s values(p_gstin,fy,p_series,1)
    on conflict (gstin,financial_year,series) do update set last_number = s.last_number + 1
    returning last_number into seq;
  return p_series || '/' || fy || '/' || lpad(seq::text,6,'0');
end;
$$;
revoke execute on all functions in schema engine from public, anon;
