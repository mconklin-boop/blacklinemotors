-- Signing choices, vehicle/delivery/GPS details, fee terms, and Care Plan service visits.
alter table public.agreements
  add column if not exists terms_confirmed boolean not null default true,
  add column if not exists rate_card jsonb,
  add column if not exists vehicle_color text,
  add column if not exists vehicle_engine text,
  add column if not exists vehicle_status text not null default 'delivered',
  add column if not exists ready_on date,
  add column if not exists delivery_odometer int,
  add column if not exists current_odometer int,
  add column if not exists odometer_updated_on date,
  add column if not exists source text,
  add column if not exists source_lot text,
  add column if not exists gps_device text,
  add column if not exists gps_serial text,
  add column if not exists gps_installed_by text,
  add column if not exists gps_installed_on date,
  add column if not exists default_days int not null default 7,
  add column if not exists reinstatement_fee_cents int not null default 5000,
  add column if not exists returned_fee_cents int not null default 2500;

do $$ begin
  alter table public.agreements add constraint agreements_vehicle_status_check
    check (vehicle_status in ('sourcing', 'reconditioning', 'ready', 'delivered'));
exception when duplicate_object then null; end $$;

create table if not exists public.service_visits (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.agreements (id) on delete cascade,
  visit_date date not null,
  odometer int not null check (odometer >= 0),
  services text,
  performed_by text not null default 'Iron Ridge Service',
  created_at timestamptz not null default now()
);
create index if not exists service_visits_agreement_idx on public.service_visits (agreement_id);
alter table public.service_visits enable row level security;

-- Portal signing: the PandaDoc packet linked to an agreement ("Review & sign").
alter table agreements add column if not exists pandadoc_document_id text;

-- One-click sign-in to the Iron Ridge Care Plan portal (one-time codes, hashed, 2-minute expiry).
create table if not exists care_plan_sso (
  code_hash text primary key,
  customer_id uuid not null references customers(id) on delete cascade,
  email text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table care_plan_sso enable row level security;
