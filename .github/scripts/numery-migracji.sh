#!/usr/bin/env bash
# Nowe migracje (scripts/NNN-*.sql) nie mogą dostać numeru, który już jest na main, ani dwóch plików o tym samym
# numerze w jednym PR. Przy równoległym scalaniu (auto-merge) dwa PR mogłyby wziąć ten sam wolny numer – drugi
# padnie tutaj po aktualizacji albo na main. Stare duplikaty sprzed 16.12 zostają (automat śledzi pliki po nazwie).
# Baza porównania: pierwszy rodzic sprawdzanego commita (merge ref PR = main, push do main = poprzedni main).
set -euo pipefail
base=$(git rev-parse HEAD^1)
nowe=$(git diff --name-only --diff-filter=A "$base" HEAD -- scripts | sed 's#^scripts/##' \
  | grep -E '^[0-9]{3}-.*\.sql$' | grep -viE -- '-rollback\.sql$' || true)
stare=$(git ls-tree --name-only "$base" scripts/ | sed 's#^scripts/##' | grep -E '^[0-9]{3}-.*\.sql$' \
  | grep -viE -- '-rollback\.sql$' | cut -c1-3 | sort -u)
bledy=0
# Transakcją każdego pliku zarządza automat (migracje-bazy.sh: begin; \i plik; zapis w misk_applied_migrations; commit;).
# Własne BEGIN;/COMMIT; w pliku kończą tę transakcję wcześniej: zapis migracji idzie poza nią, a błąd po COMMIT
# zostawia plik wykonany, ale niezapisany. Wyjątek tylko z jawnym uzasadnieniem: linia „-- misk:transakcja-wlasna: <powód>”.
wszystkie_nowe=$(git diff --name-only --diff-filter=AM "$base" HEAD -- scripts | grep -E '^scripts/[0-9]{3}-.*\.sql$' || true)
for f in $wszystkie_nowe; do
  grep -qiE '^\s*--\s*misk:transakcja-wlasna:\s*\S' "$f" && continue
  if grep -nqiE '^\s*(begin|commit|rollback|start\s+transaction|end\s+transaction)\s*;' "$f"; then
    linie=$(grep -niE '^\s*(begin|commit|rollback|start\s+transaction|end\s+transaction)\s*;' "$f" | cut -d: -f1 | tr '\n' ' ')
    echo "::error file=$f,title=Transakcja w migracji::$f – usuń BEGIN;/COMMIT; (linie: $linie). Transakcją zarządza automat migracji."; bledy=1
  fi
done
for n in $(echo "$nowe" | cut -c1-3 | sort | uniq -d); do
  echo "::error title=Numer migracji::Dwie nowe migracje z numerem $n w jednym PR."; bledy=1
done
[ -z "$nowe" ] && { echo "Brak nowych migracji."; exit $bledy; }
for f in $nowe; do
  if echo "$stare" | grep -qx "${f:0:3}"; then
    echo "::error title=Numer migracji::$f – numer ${f:0:3} jest już zajęty na main. Weź następny wolny numer."; bledy=1
  else
    echo "OK: $f"
  fi
done
exit $bledy
