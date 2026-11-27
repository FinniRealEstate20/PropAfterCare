#!/usr/bin/env bash
# Spielt Schema + Seed in die Datenbank aus $DATABASE_URL ein.
#   DATABASE_URL=postgres://… ./scripts/db-setup.sh            (Supabase)
#   DATABASE_URL=postgres://… ./scripts/db-setup.sh --local    (nacktes Postgres, legt auth-Stub an)
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL fehlt}"
cd "$(dirname "$0")/.."
if [[ "${1:-}" == "--local" ]]; then
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/test/auth_stub.sql
fi
for f in supabase/migrations/*.sql; do
  echo "→ $f"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
echo "→ supabase/seed.sql"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/seed.sql
echo "Fertig."
