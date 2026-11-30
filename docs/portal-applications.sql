-- Online applications: applicants get a portal login when they pre-qualify,
-- upload documents, get a decision, and pick from vehicle options.
-- Run once in the Supabase SQL editor (blackline-portal).

alter table public.customers
  add column if not exists stage text not null default 'customer',
  add column if not exists application jsonb not null default '{}'::jsonb,
  add column if not exists language text not null default 'en',
  add column if not exists submitted_at timestamptz,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text,
  add column if not exists purge_warned_at timestamptz;

do $$ begin
  alter table public.customers add constraint customers_stage_check
    check (stage in ('applicant', 'submitted', 'approved', 'declined', 'customer'));
exception when duplicate_object then null; end $$;

-- license / income / residence for application uploads; null for other files.
alter table public.documents add column if not exists kind text;

-- Vehicles offered to an approved applicant. Each sent option is good for 24 hours.
create table if not exists public.vehicle_options (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'offered', 'selected', 'not_selected', 'expired', 'withdrawn')),
  vehicle_year int,
  vehicle_make text not null,
  vehicle_model text not null,
  vehicle_trim text,
  mileage int,
  photo_path text,
  description text,
  cash_price_cents int,
  down_payment_cents int not null default 0,
  payment_cents int not null,
  frequency text not null default 'monthly' check (frequency in ('monthly', 'biweekly', 'weekly')),
  term_payments int,
  care_plan_note text,
  sent_at timestamptz,
  expires_at timestamptz,
  selected_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists vehicle_options_customer_idx on public.vehicle_options (customer_id);
alter table public.vehicle_options enable row level security;
-- Automation: document auto-review, auto-sourced options, PandaDoc agreements.
alter table public.customers add column if not exists review jsonb;

alter table public.vehicle_options
  add column if not exists photo_url text,
  add column if not exists vehicle_class text,
  add column if not exists source text,
  add column if not exists lot text,
  add column if not exists listing_url text,
  add column if not exists all_in_cents int,
  add column if not exists rental_cents int,
  add column if not exists care_essential_cents int,
  add column if not exists care_plus_cents int,
  add column if not exists vin text,
  add column if not exists pandadoc_document_id text,
  add column if not exists pandadoc_status text;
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
