-- Naseem Ashraf Homeopathic Clinic — Supabase schema (Phase 12, offline-first sync)
-- Project: "Clinic" (ap-south-1 Mumbai), ref fghttqedbwqfkigvfwcz
-- How to run: Supabase Dashboard → SQL Editor → paste this whole file → Run.
-- Safe to run twice: every statement is IF NOT EXISTS / ON CONFLICT safe.
--
-- DESIGN (kept simple on purpose):
-- * One table per entity, mirroring the app's local ALGDb model (v5).
-- * Each row stores the full record as JSONB in `data`, plus `updated_at`
--   (last-write-wins sync) and `deleted` (soft delete, so a delete on one
--   device propagates to the others instead of resurrecting the row).
-- * The app stays offline-first: localStorage is the working copy, this
--   database is the shared copy. Sync pushes changed rows and pulls newer
--   ones whenever the internet is available.
-- * Auth: one clinic login via Supabase Auth (email/password, created in
--   Dashboard → Authentication → Users). Row Level Security allows ONLY
--   logged-in users; anonymous access is blocked on every table.

-- ---------------------------------------------------------------- tables
create table if not exists public.clinic_patients (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_prescriptions (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_medicines (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_compounds (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_visits (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_payments (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_notes (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_bp_readings (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_sugar_readings (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_appointments (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_expenses (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_diet_templates (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_diet_assignments (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
create table if not exists public.clinic_stock_movements (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
-- Single-row clinic settings + counters (id is always 'main').
-- Counters (patient / rx / invoice / medicine codes) live here so two
-- devices never hand out the same PT- or RX- number.
create table if not exists public.clinic_meta (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- Indexes for fast sync pulls (only rows changed since last sync).
create index if not exists idx_patients_updated on public.clinic_patients (updated_at);
create index if not exists idx_prescriptions_updated on public.clinic_prescriptions (updated_at);
create index if not exists idx_medicines_updated on public.clinic_medicines (updated_at);
create index if not exists idx_compounds_updated on public.clinic_compounds (updated_at);
create index if not exists idx_visits_updated on public.clinic_visits (updated_at);
create index if not exists idx_payments_updated on public.clinic_payments (updated_at);
create index if not exists idx_notes_updated on public.clinic_notes (updated_at);
create index if not exists idx_bp_updated on public.clinic_bp_readings (updated_at);
create index if not exists idx_sugar_updated on public.clinic_sugar_readings (updated_at);
create index if not exists idx_appointments_updated on public.clinic_appointments (updated_at);
create index if not exists idx_expenses_updated on public.clinic_expenses (updated_at);
create index if not exists idx_diet_templates_updated on public.clinic_diet_templates (updated_at);
create index if not exists idx_diet_assignments_updated on public.clinic_diet_assignments (updated_at);
create index if not exists idx_stock_updated on public.clinic_stock_movements (updated_at);

-- ------------------------------------------------- row level security
-- RLS ON everywhere; only authenticated (logged-in) users may read/write.
-- Anonymous visitors get nothing, even with the anon key.
alter table public.clinic_patients enable row level security;
alter table public.clinic_prescriptions enable row level security;
alter table public.clinic_medicines enable row level security;
alter table public.clinic_compounds enable row level security;
alter table public.clinic_visits enable row level security;
alter table public.clinic_payments enable row level security;
alter table public.clinic_notes enable row level security;
alter table public.clinic_bp_readings enable row level security;
alter table public.clinic_sugar_readings enable row level security;
alter table public.clinic_appointments enable row level security;
alter table public.clinic_expenses enable row level security;
alter table public.clinic_diet_templates enable row level security;
alter table public.clinic_diet_assignments enable row level security;
alter table public.clinic_stock_movements enable row level security;
alter table public.clinic_meta enable row level security;

-- One policy per table (drop first so re-running this file is safe).
do $$
declare t text;
begin
  foreach t in array array[
    'clinic_patients','clinic_prescriptions','clinic_medicines','clinic_compounds',
    'clinic_visits','clinic_payments','clinic_notes','clinic_bp_readings',
    'clinic_sugar_readings','clinic_appointments','clinic_expenses',
    'clinic_diet_templates','clinic_diet_assignments','clinic_stock_movements','clinic_meta']
  loop
    execute format('drop policy if exists clinic_auth_all on public.%I', t);
    execute format(
      'create policy clinic_auth_all on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Keep updated_at honest: the app sends its own timestamp, but if it ever
-- forgets, the database fills in the current time.
-- (No trigger needed: updated_at has a default and the app always sets it.)
