#!/usr/bin/env bash
# Test nowych migracji z PR na kopii schematu bazy (bez danych), zanim trafią do produkcji.
#
# Zmienne:
#   SOURCE_DB_URL  – baza, z której bierzemy schemat public (sekret SUPABASE_DB_URL; tylko odczyt, pg_dump --schema-only)
#   SCHEMA_FILE    – zamiast SOURCE_DB_URL: gotowy plik schematu (np. db/schemat-public.sql)
#   TEST_DB_URL    – pusta, lokalna baza testowa (kontener postgres w GitHub Actions)
#   BASE_REF       – gałąź docelowa PR (np. main); nowe migracje = pliki scripts/NNN-*.sql dodane lub zmienione w PR
#   MIGRATIONS_DIR – katalog migracji (domyślnie scripts)
#   FILES          – (ręcznie) lista plików migracji zamiast wykrywania z PR
#
# Każda nowa migracja: uruchomienie → drugie uruchomienie (czy jest idempotentna) → ROLLBACK (jeśli jest)
# → ponowne uruchomienie. Każdy krok w transakcji, pierwszy błąd kończy test na czerwono.
# Do bazy produkcyjnej nic nie jest zapisywane.
set -euo pipefail

: "${TEST_DB_URL:?brak TEST_DB_URL}"
DIR="${MIGRATIONS_DIR:-scripts}"
REPORT="${REPORT_FILE:-/tmp/test-migracji.md}"
: > "$REPORT"
say() { echo "$*"; echo "$*" >> "$REPORT"; }
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
# Jak w Supabase: rozszerzenia w schemacie extensions widoczne bez prefiksu
export PGOPTIONS="$PGOPTIONS -c search_path=public,extensions"
T=(psql "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 -P pager=off)

# 1) Nowe migracje w PR
base="${BASE_REF:-main}"
if [ -n "${FILES:-}" ]; then # ręcznie: lista plików oddzielona spacją
  read -r -a files <<< "$FILES"
else
git fetch -q --no-tags origin "$base" 2>/dev/null || true
mapfile -t files < <(git diff --name-only --diff-filter=AM "origin/$base...HEAD" -- "$DIR" \
  | sed "s#^$DIR/##" | grep -E '^[0-9]{3}-.*\.sql$' | grep -viE -- '-rollback\.sql$' | sort -t- -k1,1n -k2 || true)
fi
if [ "${#files[@]}" -eq 0 ]; then
  say "Brak nowych migracji w tym PR – sprawdzam tylko odtworzenie schematu."
fi

# 2–3) Pusta baza z kopią schematu public (role i schematy Supabase, potem schemat z bazy albo z pliku)
source "$(dirname "$0")/baza-testowa.sh"
przygotuj_baze || { rc=$?; [ "$rc" -eq 1 ] && exit 0; exit "$rc"; }

# 4) Migracje
fail=0
step() { # $1 opis, $2 plik
  local out
  if out=$("${T[@]}" -1 -f "$DIR/$2" 2>&1); then return 0; fi
  say "❌ **$2** – $1: \`$(echo "$out" | grep -m1 -E 'ERROR' | sed -E 's/^psql:[^ ]+ //' | cut -c1-300)\`"
  echo "$out"
  return 1
}
for f in "${files[@]}"; do
  if grep -qiE '^\s*--\s*misk:recznie' "$DIR/$f"; then say "⏭️ $f – oznaczony „misk:recznie”, pominięty."; continue; fi
  rb="${f%.sql}-ROLLBACK.sql"
  step "pierwsze uruchomienie" "$f" || { fail=1; break; }
  step "drugie uruchomienie (migracja nie jest idempotentna)" "$f" || { fail=1; break; }
  if [ -f "$DIR/$rb" ]; then
    step "ROLLBACK" "$rb" || { fail=1; break; }
    step "uruchomienie po ROLLBACK" "$f" || { fail=1; break; }
    say "✅ $f (2× + ROLLBACK + ponownie)"
  else
    say "✅ $f (2×) – ⚠️ brak pliku $rb"
  fi
done
exit $fail
