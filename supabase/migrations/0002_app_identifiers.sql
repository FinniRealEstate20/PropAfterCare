-- PropAfterCare · Öffentliche Kennungen für die App-Schicht
-- Die App adressiert Käufer/Makler über Slugs und zeigt sprechende Belege
-- (KUR-…, REV-…, SRV-…). Interne UUIDs verlassen die Datenbank nicht.

alter table buyers add column if not exists slug text unique;

alter table review_requests
  add column if not exists public_id text unique,
  add column if not exists source text not null default 'cockpit'
    check (source in ('cockpit', 'cron'));

alter table form_reports add column if not exists public_id text unique;

-- Cron-Job wertet alle Käufer aus → schneller Zugriff auf erledigte Übergaben.
create index if not exists buyer_milestones_done_idx
  on buyer_milestones (milestone_id, done_at) where status = 'done';
