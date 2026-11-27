-- NUR für lokale Tests mit einem nackten Postgres (ohne Supabase).
-- Supabase stellt Schema "auth", auth.users und auth.uid() selbst bereit.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
