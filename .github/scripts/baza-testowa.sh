#!/usr/bin/env bash
# Pusta baza testowa z kopią schematu public (bez danych) – wspólne dla „Test migracji” i „Testy bazy”.
# Użycie: source .github/scripts/baza-testowa.sh; przygotuj_baze
#
# Zmienne:
#   TEST_DB_URL    – pusta, lokalna baza testowa (kontener postgres w GitHub Actions)
#   SOURCE_DB_URL  – baza, z której bierzemy schemat public (sekret SUPABASE_DB_URL; tylko odczyt, pg_dump --schema-only)
#   SCHEMA_FILE    – zamiast SOURCE_DB_URL: gotowy plik schematu (np. db/schemat-public.sql)
#   SCHEMA_SED     – opcjonalny filtr sed na kopii schematu (laboratorium na starszym Postgresie)
# Wymaga funkcji say (komunikat do logu i raportu) – jeśli jej nie ma, pisze tylko do logu.

przygotuj_baze() {
  : "${TEST_DB_URL:?brak TEST_DB_URL}"
  declare -F say >/dev/null || say() { echo "$*"; }
  export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
  # Jak w Supabase: rozszerzenia w schemacie extensions widoczne bez prefiksu
  export PGOPTIONS="$PGOPTIONS -c search_path=public,extensions"
  local T=(psql "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 -P pager=off)

  # 2) To, czego schemat public potrzebuje z Supabase (role, auth.users/auth.uid(), rozszerzenia, storage)
  "${T[@]}" <<'SQL' || return 2
do $$ begin
  perform 1;
  if not exists (select from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select from pg_roles where rolname='authenticator') then create role authenticator nologin; end if;
  if not exists (select from pg_roles where rolname='supabase_admin') then create role supabase_admin nologin; end if;
  if not exists (select from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  if not exists (select from pg_roles where rolname='supabase_storage_admin') then create role supabase_storage_admin nologin; end if;
  if not exists (select from pg_roles where rolname='dashboard_user') then create role dashboard_user nologin; end if;
end $$;
create schema if not exists extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now());
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role', true), '')::text $$;
create or replace function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key, name text not null unique, owner uuid, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], avif_autodetection boolean default false,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table if not exists storage.objects (
  id uuid primary key default extensions.gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
alter table storage.objects enable row level security;
do $$ begin
  if not exists (select from pg_publication where pubname='supabase_realtime') then create publication supabase_realtime; end if;
end $$;
SQL
  
  # 3) Schemat public z bazy (bez danych) albo z pliku
  schema=$(mktemp --suffix=.sql)
  if [ -n "${SOURCE_DB_URL:-}" ]; then
    pg_dump "$SOURCE_DB_URL" --schema-only --schema=public --no-owner --no-comments \
      --no-publications --no-subscriptions -f "$schema" || return 2
  elif [ -n "${SCHEMA_FILE:-}" ] && [ -s "$SCHEMA_FILE" ]; then
    cp "$SCHEMA_FILE" "$schema"
  else
    say "⚠️ Brak sekretu SUPABASE_DB_URL i pliku schematu – baza testowa pominięta."
    return 1
  fi
  # Supabase ma schemat public już utworzony; w czystej bazie też istnieje
  sed -i -E '/^CREATE SCHEMA public;$/d; /^COMMENT ON SCHEMA public /d' "$schema"
  # Laboratorium Guardiana na Postgresie 16 (tools/guardian/lab.sh): dodatkowy filtr sed, np. bez prawa MAINTAIN (17+)
  if [ -n "${SCHEMA_SED:-}" ]; then sed -i -E "$SCHEMA_SED" "$schema"; fi
  errs=/tmp/schemat-bledy.log
  psql "$TEST_DB_URL" -X -q -P pager=off -f "$schema" 2> "$errs" >/dev/null || true
  nerr=$(grep -c 'ERROR' "$errs" || true)
  tables=$("${T[@]}" -tA -c "select count(*) from pg_tables where schemaname='public'")
  say "Kopia schematu: $tables tabel w public$([ "$nerr" -gt 0 ] && echo ", $nerr błędów odtwarzania (zobacz log)")."
  if [ "$nerr" -gt 0 ]; then grep 'ERROR' "$errs" | sort | uniq -c | sort -rn | head -20; fi

  # Schemat z pliku (PR bez sekretu bazy) bywa starszy niż main: migracje scalone do gałęzi
  # docelowej po ostatniej aktualizacji db/schemat-public.sql dokładamy tak, jak zrobił to automat po scaleniu.
  if [ -z "${SOURCE_DB_URL:-}" ] && [ -n "${SCHEMA_FILE:-}" ]; then
    local base="${BASE_REF:-main}" since f n=0
    git fetch -q --no-tags origin "$base" 2>/dev/null || true
    since=$(git log -1 --format=%H "origin/$base" -- "$SCHEMA_FILE" 2>/dev/null || true)
    if [ -n "$since" ]; then
      for f in $(git diff --name-only --diff-filter=AM "$since" "origin/$base" -- scripts \
          | sed 's#^scripts/##' | grep -E '^[0-9]{3}-.*\.sql$' | grep -viE -- '-rollback\.sql$' | sort -t- -k1,1n -k2); do
        grep -qiE '^\s*--\s*misk:recznie' "scripts/$f" 2>/dev/null && continue
        git show "origin/$base:scripts/$f" | "${T[@]}" -1 >/dev/null || { say "⚠️ Migracja z $base nie weszła na kopię schematu: $f"; return 2; }
        n=$((n + 1))
      done
      [ "$n" -gt 0 ] && say "Dołożone migracje z $base nowsze niż $SCHEMA_FILE: $n."
    fi
  fi
  return 0
}
