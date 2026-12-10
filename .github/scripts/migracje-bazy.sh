#!/usr/bin/env bash
# Automatyczne uruchamianie migracji SQL po scaleniu do main.
#
# Zmienne:
#   DATABASE_URL      – connection string bazy (sekret GitHub SUPABASE_DB_URL, Session pooler)
#   MIGRATIONS_DIR    – katalog z migracjami (np. scripts albo sql/sk)
#   BASELINE_MAX      – przy PIERWSZYM uruchomieniu pliki o numerze ≤ tej liczby są tylko
#                       oznaczane jako „już w bazie” (wklejone wcześniej ręcznie), bez uruchamiania
#   MARK_ONLY         – (opcjonalnie) nazwy plików oddzielone spacją/przecinkiem: oznacz jako
#                       wykonane BEZ uruchamiania (gdy ktoś wkleił plik ręcznie)
#   DRY_RUN=1         – tylko pokaż, co zostałoby uruchomione
#
# Migracja = plik NNN-nazwa.sql w MIGRATIONS_DIR (bez -ROLLBACK). Plik z linią
# „-- misk:recznie” jest pomijany (do ręcznego uruchomienia). Pliki idą po kolei
# (numer, potem nazwa), każdy w transakcji; pierwszy błąd zatrzymuje resztę.
set -euo pipefail

: "${MIGRATIONS_DIR:?brak MIGRATIONS_DIR}"
: "${BASELINE_MAX:?brak BASELINE_MAX}"
REPORT="${REPORT_FILE:-/tmp/migracje-raport.md}"
: > "$REPORT"
say() { echo "$*"; echo "$*" >> "$REPORT"; }

if [ -z "${DATABASE_URL:-}" ]; then
  say "⚠️ Brak sekretu **SUPABASE_DB_URL** – migracje nie zostały uruchomione. Dodaj sekret w GitHub → Settings → Secrets and variables → Actions."
  exit 0
fi

export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -P pager=off)
TABLE="public.misk_applied_migrations"

list_files() { # $1 = lista nazw plików (po jednej w linii)
  grep -E '^[0-9]{3}-.*\.sql$' | grep -viE -- '-rollback\.sql$' | sort -t- -k1,1n -k2 || true
}

# 1) Tabela wykonanych migracji (RLS włączone, bez dostępu z API).
# 0) Połączenie – czytelny komunikat zamiast samego czerwonego krzyżyka.
if ! conn_err=$("${PSQL[@]}" -tA -c "select 1" 2>&1 >/dev/null); then
  reason=$(echo "$conn_err" | grep -oE 'FATAL: +.*' | head -1 | sed -E 's#postgres(ql)?://[^ ]*#<adres>#g' || true)
  case "$conn_err" in
    *"password authentication failed"*) hint="Złe hasło w sekrecie SUPABASE_DB_URL (sprawdź, czy nie zostało [YOUR-PASSWORD] albo nawiasy [ ])." ;;
    *"Tenant or user not found"*) hint="Zły użytkownik w adresie – w Session pooler ma być postgres.<id projektu>." ;;
    *"Network is unreachable"*|*"could not translate host"*) hint="Adres to „Direct connection” – w Supabase → Connect wybierz „Session pooler”." ;;
    *) hint="Sprawdź sekret SUPABASE_DB_URL (Supabase → Connect → Session pooler)." ;;
  esac
  say "❌ Nie mogę połączyć się z bazą. $hint"
  [ -n "$reason" ] && say "Odpowiedź bazy: \`$reason\`"
  echo "$conn_err" | sed -E 's#postgres(ql)?://[^ ]*#<adres>#g'
  exit 1
fi

existed=$("${PSQL[@]}" -tA -c "select to_regclass('$TABLE') is not null")
"${PSQL[@]}" <<SQL
create table if not exists $TABLE (
  filename    text primary key,
  applied_at  timestamptz not null default now(),
  how         text not null check (how in ('baseline','auto','marked')),
  git_sha     text,
  checksum    text
);
alter table $TABLE enable row level security;
revoke all on $TABLE from anon, authenticated;
SQL

# 2) Pierwsze uruchomienie: pliki do numeru BASELINE_MAX były już wklejone ręcznie.
if [ "$existed" != "t" ]; then
  n=0; sql=$(mktemp)
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    [ $((10#${f%%-*})) -le $((10#$BASELINE_MAX)) ] || continue
    echo "insert into $TABLE(filename, how, git_sha) values ('${f//\'/\'\'}','baseline','${GITHUB_SHA:-}') on conflict do nothing;" >> "$sql"
    n=$((n+1))
  done < <(ls -1 "$MIGRATIONS_DIR" | list_files)
  "${PSQL[@]}" -1 -f "$sql"; rm -f "$sql"
  say "ℹ️ Pierwsze uruchomienie: oznaczono $n plików do numeru $BASELINE_MAX jako już wykonane (bez uruchamiania)."
fi

# 3) Ręczne oznaczenie (plik wklejony wcześniej w SQL Editor).
if [ -n "${MARK_ONLY:-}" ]; then
  for f in ${MARK_ONLY//,/ }; do
    f=$(basename "$f")
    [ -f "$MIGRATIONS_DIR/$f" ] || { say "❌ Nie ma pliku $MIGRATIONS_DIR/$f – nie oznaczono."; exit 1; }
    "${PSQL[@]}" -c "insert into $TABLE(filename, how, git_sha) values ('${f//\'/\'\'}','marked','${GITHUB_SHA:-}') on conflict do nothing"
    say "☑️ $f – oznaczono jako wykonane (bez uruchamiania)."
  done
fi

# 4) Co zostało do uruchomienia?
applied=$("${PSQL[@]}" -tA -c "select filename from $TABLE")
pending=()
while IFS= read -r f; do
  [ -n "$f" ] || continue
  grep -qxF -- "$f" <<<"$applied" && continue
  pending+=("$f")
done < <(ls -1 "$MIGRATIONS_DIR" | list_files)

if [ ${#pending[@]} -eq 0 ]; then
  say "✅ Baza aktualna – brak nowych migracji w \`$MIGRATIONS_DIR\`."
  exit 0
fi

say "Nowe migracje (${#pending[@]}): ${pending[*]}"
[ "${DRY_RUN:-}" = "1" ] && { say "(DRY_RUN – nic nie uruchomiono)"; exit 0; }

ok=0
for f in "${pending[@]}"; do
  path="$MIGRATIONS_DIR/$f"
  if grep -qiE '^\s*--\s*misk:recznie' "$path"; then
    say "⏸️ $f – oznaczony „-- misk:recznie”, pominięty (uruchom ręcznie, potem oznacz)."
    continue
  fi
  sum=$(sha256sum "$path" | cut -c1-16)
  wrapper=$(mktemp)
  {
    echo "begin;"
    echo "\\i $path"
    echo "insert into $TABLE(filename, how, git_sha, checksum) values ('${f//\'/\'\'}','auto','${GITHUB_SHA:-}','$sum') on conflict (filename) do nothing;"
    echo "commit;"
  } > "$wrapper"
  if out=$("${PSQL[@]}" -f "$wrapper" 2>&1); then
    say "✅ $f – wykonano."
    ok=$((ok+1))
  else
    say "❌ $f – BŁĄD, zmiany z tego pliku wycofane. Kolejne pliki wstrzymane."
    say '```'
    echo "$out" | grep -vE '^(WARNING|NOTICE|OSTRZEŻENIE|UWAGA)' | tail -15 >> "$REPORT"
    echo "$out" | tail -30
    say '```'
    say "Jeśli ten plik był już wcześniej wklejony ręcznie: Actions → „Migracje bazy” → Run workflow → wpisz jego nazwę w „Oznacz jako wykonane”."
    exit 1
  fi
  rm -f "$wrapper"
done
say "Gotowe: wykonano $ok z ${#pending[@]}."
