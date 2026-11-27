-- PropAfterCare · Initiales Schema (Pilot Paderborn)
-- Bildet die heutigen localStorage-/In-Memory-Stores 1:1 ab, damit der Umstieg
-- ohne Änderung der Domain-Logik möglich ist. Noch nicht im Code-Pfad aktiv.
--
-- Rollen:
--   Käufer  → auth.users, verknüpft über buyers.auth_user_id (Magic Link)
--   Makler  → auth.users, verknüpft über brokers.auth_user_id
--   Backoffice → Service-Role (umgeht RLS) bzw. Claim app_metadata.role = 'backoffice'

create extension if not exists "pgcrypto";

-- ───────────────────────── Enums ─────────────────────────
create type property_type as enum ('ownUse', 'investment-self', 'investment-managed');
create type milestone_status as enum ('open', 'in_progress', 'done');
create type submission_channel as enum ('inhouse', 'external_link', 'communal_pdf');
create type submission_status as enum ('draft', 'submitted', 'confirmed', 'failed');
create type report_reason as enum ('link_broken', 'form_changed', 'wrong_info', 'office_moved', 'other');
create type report_status as enum ('under_review', 'confirmed', 'rejected');
create type reported_by as enum ('broker', 'buyer');
create type mail_delivery as enum ('sent', 'preview', 'failed');

-- ───────────────────────── Makler ─────────────────────────
create table brokers (
  id               uuid primary key default gen_random_uuid(),
  auth_user_id     uuid unique references auth.users (id) on delete set null,
  slug             text unique not null,
  name             text not null,
  company          text not null,
  city             text not null,
  email            text not null,
  phone            text,
  photo_url        text,
  brand_color      text not null default '#0469c4',
  google_review_url text,
  created_at       timestamptz not null default now()
);

-- ───────────────────────── Käufer ─────────────────────────
create table buyers (
  id               uuid primary key default gen_random_uuid(),
  auth_user_id     uuid unique references auth.users (id) on delete set null,
  broker_id        uuid not null references brokers (id) on delete restrict,
  name             text not null,
  email            text not null,
  language         text not null default 'de',
  property_type    property_type not null,
  city             text not null,
  address          text,
  old_address      text,
  move_in_date     date,
  ai_chat_first_used_at timestamptz,
  created_at       timestamptz not null default now()
);
create index buyers_broker_idx on buyers (broker_id);

-- Sensible Profildaten (IBAN, Steuer-ID, Zählerstände) getrennt halten:
-- erleichtert Löschkonzept, Verschlüsselung (pgsodium/Vault) und Export.
create table buyer_profiles (
  buyer_id         uuid primary key references buyers (id) on delete cascade,
  data             jsonb not null default '{}'::jsonb,
  completeness     smallint not null default 0 check (completeness between 0 and 100),
  updated_at       timestamptz not null default now()
);

-- ───────────────────────── Meilensteine ─────────────────────────
create table buyer_milestones (
  buyer_id         uuid not null references buyers (id) on delete cascade,
  milestone_id     text not null,
  status           milestone_status not null default 'open',
  done_at          timestamptz,               -- Basis für den Reputations-Trigger
  updated_at       timestamptz not null default now(),
  primary key (buyer_id, milestone_id),
  check ((status = 'done') = (done_at is not null))
);

-- ───────────────────────── Einreichungen ─────────────────────────
create table submissions (
  id                uuid primary key default gen_random_uuid(),
  buyer_id          uuid not null references buyers (id) on delete cascade,
  form_id           text not null,
  channel           submission_channel not null,
  status            submission_status not null default 'submitted',
  client_receipt_id text not null,
  server_receipt_id text not null unique,
  source            text,
  data              jsonb not null default '{}'::jsonb,
  submitted_at      timestamptz not null default now(),
  persisted_at      timestamptz not null default now(),
  unique (buyer_id, client_receipt_id)
);
create index submissions_buyer_idx on submissions (buyer_id, submitted_at desc);

-- ───────────────────────── Reputation ─────────────────────────
create table review_requests (
  id                uuid primary key default gen_random_uuid(),
  buyer_id          uuid not null references buyers (id) on delete cascade,
  broker_id         uuid not null references brokers (id) on delete cascade,
  recipient         text not null,
  subject           text not null,
  delivery          mail_delivery not null,
  provider_id       text,
  error             text,
  conditions_snapshot jsonb not null,
  created_at        timestamptz not null default now()
);
-- Höchstens eine erfolgreiche Anfrage pro Käufer.
create unique index review_requests_one_per_buyer
  on review_requests (buyer_id) where delivery <> 'failed';

-- ───────────────────────── Mitkuration ─────────────────────────
create table form_reports (
  id                uuid primary key default gen_random_uuid(),
  form_id           text not null,
  broker_id         uuid not null references brokers (id) on delete cascade,
  reported_by       reported_by not null,
  reporter_name     text not null,
  reason            report_reason not null,
  note              text not null default '',
  status            report_status not null default 'under_review',
  points            smallint not null default 0,
  resolution_note   text,
  created_at        timestamptz not null default now(),
  resolved_at       timestamptz
);
create unique index form_reports_one_open
  on form_reports (form_id, broker_id) where status = 'under_review';
create index form_reports_status_idx on form_reports (status, created_at);

-- Punkte pro Quartal → Bestenliste & 3/6/9-Belohnungen
create view curator_points_quarter as
  select broker_id,
         date_trunc('quarter', resolved_at) as quarter,
         sum(points)::int as points
    from form_reports
   where status = 'confirmed'
   group by broker_id, date_trunc('quarter', resolved_at);

-- ───────────────────────── Row Level Security ─────────────────────────
alter table brokers          enable row level security;
alter table buyers           enable row level security;
alter table buyer_profiles   enable row level security;
alter table buyer_milestones enable row level security;
alter table submissions      enable row level security;
alter table review_requests  enable row level security;
alter table form_reports     enable row level security;

create or replace function current_broker_id() returns uuid
  language sql stable security definer set search_path = public as
  $$ select id from brokers where auth_user_id = auth.uid() $$;

create or replace function current_buyer_id() returns uuid
  language sql stable security definer set search_path = public as
  $$ select id from buyers where auth_user_id = auth.uid() $$;

-- Makler: eigener Datensatz. Käufer: Branding ihres Maklers lesen.
create policy brokers_self on brokers for select
  using (id = current_broker_id()
         or id = (select broker_id from buyers where id = current_buyer_id()));

-- Käufer sehen sich selbst; Makler sehen ihre Käufer.
create policy buyers_read on buyers for select
  using (id = current_buyer_id() or broker_id = current_broker_id());

-- Profil (IBAN, Steuer-ID) ausschließlich für den Käufer selbst – NICHT für den Makler.
create policy profiles_own on buyer_profiles for all
  using (buyer_id = current_buyer_id())
  with check (buyer_id = current_buyer_id());

-- Meilensteine: Käufer schreibt, Makler liest (Live-Cockpit via Realtime).
create policy milestones_own on buyer_milestones for all
  using (buyer_id = current_buyer_id())
  with check (buyer_id = current_buyer_id());
create policy milestones_broker_read on buyer_milestones for select
  using (buyer_id in (select id from buyers where broker_id = current_broker_id()));

-- Einreichungen: Käufer schreibt; Makler sieht nur Metadaten über eine View (kein data-Feld).
create policy submissions_own on submissions for all
  using (buyer_id = current_buyer_id())
  with check (buyer_id = current_buyer_id());

create view broker_submission_feed with (security_invoker = true) as
  select s.id, s.buyer_id, s.form_id, s.channel, s.status, s.server_receipt_id, s.submitted_at
    from submissions s
    join buyers b on b.id = s.buyer_id
   where b.broker_id = current_broker_id();

-- Bewertungsanfragen: nur der Makler liest; geschrieben wird per Service-Role (Trigger-Job).
create policy review_requests_broker_read on review_requests for select
  using (broker_id = current_broker_id());

-- Mitkuration: Makler meldet & liest eigene Meldungen; Entscheidung nur Backoffice (Service-Role).
create policy form_reports_broker_read on form_reports for select
  using (broker_id = current_broker_id());
create policy form_reports_broker_insert on form_reports for insert
  with check (broker_id = current_broker_id() and status = 'under_review' and points = 0);
