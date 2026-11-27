-- =============================================================================
-- 0004 — Bewertungs-Trigger + Mitkuration
-- =============================================================================
--   buyer_profiles.ai_chat_first_used_at  Trigger-Bedingung „KI-Chat ≥ 1× genutzt“
--   review_requests                       versandte Bewertungsanfragen (max. 1 je Käufer)
--   form_reports                          Meldungen veralteter Formulare (Mitkuration)
--
-- Schreibzugriffe auf review_requests und Entscheidungen auf form_reports
-- laufen ausschließlich über den Service-Role-Client (Cron, Backoffice).
-- Makler lesen die Zeilen ihrer Org; Meldungen dürfen Makler und Käufer
-- der Org selbst anlegen.
-- =============================================================================

alter table public.buyer_profiles
  add column if not exists ai_chat_first_used_at timestamptz;

-- Cron sucht Käufer mit erledigter Übergabe → schneller Zugriff
create index if not exists buyer_milestones_done_idx
  on public.buyer_milestones (milestone_key, completed_at) where status = 'done';

-- -----------------------------------------------------------------------------
-- review_requests
-- -----------------------------------------------------------------------------
create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  org_id uuid not null references public.orgs(id) on delete cascade,
  buyer_id uuid not null references public.buyer_profiles(user_id) on delete cascade,
  recipient citext not null,
  subject text not null,
  delivery text not null check (delivery in ('sent', 'preview', 'failed')),
  source text not null check (source in ('cockpit', 'cron')),
  provider_id text,
  error text,
  conditions_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists review_requests_org_idx on public.review_requests(org_id, created_at desc);
-- Höchstens eine erfolgreiche (oder protokollierte) Anfrage pro Käufer
create unique index if not exists review_requests_one_per_buyer
  on public.review_requests (buyer_id) where delivery <> 'failed';

alter table public.review_requests enable row level security;

create policy review_requests_broker_read on public.review_requests
  for select using (org_id = public.current_broker_org());

-- -----------------------------------------------------------------------------
-- form_reports
-- -----------------------------------------------------------------------------
create table if not exists public.form_reports (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  org_id uuid not null references public.orgs(id) on delete cascade,
  reporter_user_id uuid references auth.users(id) on delete set null,
  reported_by text not null check (reported_by in ('broker', 'buyer')),
  reporter_name text not null,
  form_id text not null,
  reason text not null check (reason in ('link_broken', 'form_changed', 'wrong_info', 'office_moved', 'other')),
  note text not null default '',
  status text not null default 'under_review' check (status in ('under_review', 'confirmed', 'rejected')),
  points smallint not null default 0,
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists form_reports_status_idx on public.form_reports(status, created_at);
-- Eine offene Meldung je Formular und Org; Doppelmeldungen werden zusammengeführt
create unique index if not exists form_reports_one_open
  on public.form_reports (form_id, org_id) where status = 'under_review';

alter table public.form_reports enable row level security;

create policy form_reports_org_read on public.form_reports
  for select using (
    org_id = public.current_broker_org() or org_id = public.current_buyer_org()
  );

create policy form_reports_insert on public.form_reports
  for insert with check (
    status = 'under_review' and points = 0 and reporter_user_id = auth.uid() and (
      (reported_by = 'broker' and org_id = public.current_broker_org()) or
      (reported_by = 'buyer'  and org_id = public.current_buyer_org())
    )
  );
