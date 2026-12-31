#!/usr/bin/env bash
# MiSK – test syntetyczny potoku kopii zapasowych (projekt sejfu w prywatnym repo misk-sejf: docs/projekt-sejfu.md, rozdz. 10.1).
# Lokalny, tymczasowy Postgres + age + OpenSSL Ed25519; dane wymyślone; ZERO połączeń z produkcją i bez sekretów.
# Sprawdza: spójną migawkę, szyfrowanie do 2 kluczy, podpis manifestu, sumy SHA-256, wykrycie uszkodzeń,
# złego klucza, obciętego transferu, braku pliku, blokadę nakładania zadań, pełne odtworzenie i odtworzenie jednej firmy.
# Użycie: bash tools/kopie/test-syntetyczny.sh   (nie jako root – initdb tego nie pozwala)
# Zmienne: W – katalog roboczy (domyślnie tymczasowy), PGBIN – katalog z initdb/pg_ctl (domyślnie wykrywany).
set -uo pipefail
cd /tmp
W=${W:-$(mktemp -d)/kopie}; rm -rf "$W"; mkdir -p "$W"/{pg,files,vault,keys,restore}
PASS=0; FAIL=0; R="$W/wyniki.txt"; : > "$R"
ok(){ echo "PASS  $*" | tee -a "$R"; PASS=$((PASS+1)); }
bad(){ echo "FAIL  $*" | tee -a "$R"; FAIL=$((FAIL+1)); }
expect_fail(){ local d="$1"; shift; if "$@" >/dev/null 2>&1; then bad "$d (operacja przeszła, a nie powinna)"; else ok "$d"; fi; }
PGB=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
$PGB/initdb -D "$W/pg/data" -U postgres -A trust >/dev/null
$PGB/pg_ctl -D "$W/pg/data" -o "-p 55432 -k $W/pg -c listen_addresses=''" -l "$W/pg/log" start >/dev/null
export PGHOST="$W/pg" PGPORT=55432 PGUSER=postgres
psql -q -c "create database prod" -c "create database restore_full" -c "create database restore_one"
P="psql -X -q -v ON_ERROR_STOP=1 -d prod"
$P <<'SQL'
create table companies(id text primary key, name text, nip text, deleted_at timestamptz);
create table users(id text primary key, email text, password_hash text, totp_secret_enc text);
create table company_users(company_id text references companies on delete cascade, user_id text references users, role text);
create table sales_invoices(id serial primary key, company_id text references companies on delete cascade, number text, gross numeric(14,2), ksef_number text);
create table documents(id serial primary key, company_id text references companies on delete cascade, file_path text, sha256 text, file_size bigint);
create table bank_transactions(id serial primary key, company_id text references companies on delete cascade, amount numeric(14,2), title text);
alter table sales_invoices enable row level security;
create policy tenant on sales_invoices using (company_id = current_setting('app.company', true));
create or replace function trg_gross_nonneg() returns trigger language plpgsql as $$ begin if new.gross < 0 then raise exception 'ujemne'; end if; return new; end $$;
create trigger t_gross before insert or update on sales_invoices for each row execute function trg_gross_nonneg();
insert into companies values ('c1','Syntetyczna Kwiaciarnia','0000000001',null),('c2','Syntetyczna Budowa','0000000002',null),('c3','Syntetyczne Biuro','0000000003',null);
insert into users values ('u1','a@example.test','$2b$10$x','enc:aaa'),('u2','b@example.test','$2b$10$y',null);
insert into company_users values ('c1','u1','company_owner'),('c2','u1','company_owner'),('c3','u2','accountant');
insert into sales_invoices(company_id,number,gross,ksef_number) select 'c'||(1+g%3), 'FV/'||g, (g*13.37)::numeric(14,2), 'KSEF-'||g from generate_series(1,3000) g;
insert into bank_transactions(company_id,amount,title) select 'c'||(1+g%3), (g*-1.11)::numeric(14,2), 'Przelew '||g from generate_series(1,9000) g;
SQL
# pliki „Blob” (syntetyczne)
for c in c1 c2 c3; do mkdir -p "$W/files/documents/$c"; for i in 1 2 3 4; do head -c $((20000+RANDOM)) /dev/urandom > "$W/files/documents/$c/f$i.pdf"; s=$(sha256sum "$W/files/documents/$c/f$i.pdf"|cut -d' ' -f1); sz=$(stat -c%s "$W/files/documents/$c/f$i.pdf"); $P -c "insert into documents(company_id,file_path,sha256,file_size) values ('$c','documents/$c/f$i.pdf','$s',$sz)"; done; done

# --- klucze: sejf ma klucz prywatny age (offline), worker zna tylko publiczny; manifest podpisany Ed25519 workera
age-keygen -o "$W/keys/vault-recovery.key" 2>/dev/null; REC=$(age-keygen -y "$W/keys/vault-recovery.key")
age-keygen -o "$W/keys/vault-recovery-2.key" 2>/dev/null; REC2=$(age-keygen -y "$W/keys/vault-recovery-2.key")   # drugi klucz (break-glass, druga osoba)
openssl genpkey -algorithm ed25519 -out "$W/keys/worker-sign.pem" 2>/dev/null; openssl pkey -in "$W/keys/worker-sign.pem" -pubout -out "$W/keys/worker-sign.pub"

backup(){ # $1 = id kopii
  local id=$1 d="$W/vault/$1"; mkdir -p "$d/files"
  [ -e "$W/backup.lock" ] && { echo "zadanie już trwa" >&2; return 9; }; : > "$W/backup.lock"
  local t0=$(date +%s%N)
  pg_dump -d prod -Fc --serializable-deferrable --no-owner -f "$d/db.dump" || { rm -f "$W/backup.lock"; return 2; }
  # pliki: lista z bazy (spójna z dumpem: ścieżki i sumy z tej samej migawki) – kopiujemy tylko pliki z sumą zgodną z bazą
  pg_restore -f - --data-only -t documents "$d/db.dump" | awk '/^COPY/{f=1;next} /^\\\./{f=0} f' > "$d/docs.tsv"
  local miss=0
  while IFS=$'\t' read -r _id _c path sha _sz; do
    if [ -f "$W/files/$path" ] && [ "$(sha256sum "$W/files/$path"|cut -d' ' -f1)" = "$sha" ]; then
      age -r "$REC" -r "$REC2" -o "$d/files/$sha.age" "$W/files/$path"; else miss=$((miss+1)); echo "$path" >> "$d/missing.txt"; fi
  done < "$d/docs.tsv"
  age -r "$REC" -r "$REC2" -o "$d/db.dump.age" "$d/db.dump"; rm -f "$d/db.dump" "$d/docs.tsv"
  local counts=$(psql -d prod -XAtc "select json_object_agg(t,n) from (select 'companies' t,count(*) n from companies union all select 'sales_invoices',count(*) from sales_invoices union all select 'bank_transactions',count(*) from bank_transactions union all select 'documents',count(*) from documents) x")
  ( cd "$d" && find . -type f ! -name manifest.json ! -name manifest.sig ! -name sha256.txt | sort | xargs sha256sum ) > "$d/sha256.txt"
  printf '{"id":"%s","utc":"%s","schema":"syntetyczny-1","scope":["db:public","files:documents"],"counts":%s,"missing_files":%d,"sha256_list_sha256":"%s","duration_ms":%d}\n' \
    "$id" "$(date -u +%FT%TZ)" "$counts" "$miss" "$(sha256sum "$d/sha256.txt"|cut -d' ' -f1)" $(( ($(date +%s%N)-t0)/1000000 )) > "$d/manifest.json"
  openssl pkeyutl -sign -inkey "$W/keys/worker-sign.pem" -rawin -in "$d/manifest.json" -out "$d/manifest.sig"
  rm -f "$W/backup.lock"; [ $miss -eq 0 ] || return 3
}
verify(){ # weryfikacja w sejfie: podpis, sumy, deszyfr próbny (klucz sejfu), pg_restore --list
  local d="$W/vault/$1" key=${2:-$W/keys/vault-recovery.key}
  openssl pkeyutl -verify -pubin -inkey "$W/keys/worker-sign.pub" -rawin -in "$d/manifest.json" -sigfile "$d/manifest.sig" >/dev/null || return 11
  [ "$(sha256sum "$d/sha256.txt"|cut -d' ' -f1)" = "$(python3 -c "import json,sys;print(json.load(open('$d/manifest.json'))['sha256_list_sha256'])")" ] || return 12
  ( cd "$d" && sha256sum -c --quiet sha256.txt ) || return 13
  { age -d -i "$key" "$d/db.dump.age" > "$W/restore/$1.tmp" && mv "$W/restore/$1.tmp" "$W/restore/$1.dump"; } || return 14
  pg_restore --list "$W/restore/$1.dump" >/dev/null || return 15
  for f in "$d"/files/*.age; do age -d -i "$key" "$f" > /dev/null || return 16; done
}
restore_full(){ psql -q -d "$2" -c "drop schema public cascade; create schema public"; pg_restore -d "$2" --no-owner --exit-on-error "$W/restore/$1.dump"; }

echo "== 1. Kopia A i weryfikacja"; backup A && ok "kopia A utworzona (spójny pg_dump --serializable-deferrable + pliki z sumami z tej samej migawki)" || bad "kopia A"
verify A && ok "weryfikacja A: podpis manifestu, sumy SHA-256, odszyfrowanie, pg_restore --list" || bad "weryfikacja A ($?)"
echo "== 2. Pełne odtworzenie do czystej bazy"; restore_full A restore_full && ok "pełne odtworzenie A" || bad "pełne odtworzenie A"
q(){ psql -d "$1" -XAtc "$2"; }
eq(){ [ -n "$1" ] && [ "$1" = "$2" ]; }
for t in companies sales_invoices bank_transactions documents company_users users; do eq "$(q prod "select count(*) from $t")" "$(q restore_full "select count(*) from $t")" && ok "liczba wierszy $t zgodna" || bad "liczba wierszy $t"; done
eq "$(q prod "select sum(gross) from sales_invoices")" "$(q restore_full "select sum(gross) from sales_invoices")" && ok "suma brutto faktur zgodna (saldo)" || bad "suma brutto"
[ "$(q restore_full "select count(*) from pg_policies where policyname='tenant'")" = 1 ] && ok "polityka RLS odtworzona" || bad "RLS"
expect_fail "trigger odtworzony (blokuje ujemne brutto)" psql -d restore_full -v ON_ERROR_STOP=1 -c "insert into sales_invoices(company_id,number,gross) values('c1','X',-1)"
# pliki: odszyfruj i porównaj sumy z bazą odtworzoną
okf=1; while IFS='|' read -r p s; do age -d -i "$W/keys/vault-recovery.key" "$W/vault/A/files/$s.age" | sha256sum | grep -q "$s" || okf=0; done < <(q restore_full "select file_path||'|'||sha256 from documents")
[ $okf = 1 ] && ok "wszystkie pliki odtworzone i zgodne z sumami w bazie" || bad "pliki"
echo "== 3. Drugi klucz (break-glass) odszyfrowuje"; verify A "$W/keys/vault-recovery-2.key" && ok "klucz zapasowy (druga osoba) odszyfrowuje kopię" || bad "klucz zapasowy"
echo "== 4. Testy negatywne"
age-keygen -o "$W/keys/zly.key" 2>/dev/null
expect_fail "błędny klucz nie odszyfruje kopii" verify A "$W/keys/zly.key"
cp -r "$W/vault/A" "$W/vault/B1"; printf 'X' | dd of="$W/vault/B1/db.dump.age" bs=1 seek=5000 conv=notrunc 2>/dev/null
expect_fail "uszkodzony bajt w zaszyfrowanym dumpie wykryty" verify B1
cp -r "$W/vault/A" "$W/vault/B2"; truncate -s -4096 "$W/vault/B2/db.dump.age"
expect_fail "przerwany/niepełny transfer (obcięty plik) wykryty" verify B2
cp -r "$W/vault/A" "$W/vault/B3"; sed -i 's/"missing_files":0/"missing_files":0 /' "$W/vault/B3/manifest.json"
expect_fail "podmieniony manifest (zły podpis) wykryty" verify B3
cp -r "$W/vault/A" "$W/vault/B4"; rm "$(ls "$W"/vault/B4/files/*.age | head -1)"
expect_fail "brak pliku w kopii wykryty" verify B4
mv "$W/files/documents/c2/f3.pdf" "$W/files/f3.bak"; backup C; rc=$?; [ $rc = 3 ] && ok "brak załącznika w źródle: kopia C oznaczona jako niepełna (missing.txt, kod 3) – do kwarantanny" || bad "brak załącznika (rc=$rc)"; mv "$W/files/f3.bak" "$W/files/documents/c2/f3.pdf"
: > "$W/backup.lock"; backup D; rc=$?; rm -f "$W/backup.lock"; [ $rc = 9 ] && ok "blokada przed nakładaniem zadań działa" || bad "lock ($rc)"
age-keygen -o "$W/keys/worker-tylko-zapis.key" 2>/dev/null   # worker nie ma klucza sejfu
expect_fail "tożsamość zapisująca (worker) nie odczyta kopii" age -d -i "$W/keys/worker-tylko-zapis.key" "$W/vault/A/db.dump.age"
echo "== 5. Spójność przy zapisach równoległych"
( for i in $(seq 1 400); do psql -d prod -Xqc "begin; insert into sales_invoices(company_id,number,gross) values('c1','R$i',10); insert into bank_transactions(company_id,amount,title) values('c1',10,'R$i'); commit;" ; done ) &
sleep 0.3; backup E; wait
age -d -i "$W/keys/vault-recovery.key" "$W/vault/E/db.dump.age" > "$W/restore/E.dump"; restore_full E restore_one
a=$(q restore_one "select count(*) from sales_invoices where number like 'R%'"); b=$(q restore_one "select count(*) from bank_transactions where title like 'R%'")
[ "${a:-0}" -gt 0 ] && eq "$a" "$b" && ok "migawka transakcyjnie spójna podczas zapisów (faktury R*=$a, przelewy R*=$b)" || bad "spójność ($a vs $b)"
echo "== 6. Odtworzenie jednej firmy (c2) bez naruszania innych"
psql -q -d prod -c "delete from companies where id='c2'"   # „błędne usunięcie firmy” w syntetycznej produkcji
before_c1=$(q prod "select count(*)||':'||sum(gross) from sales_invoices where company_id='c1'")
psql -q -d restore_one -c "drop schema public cascade; create schema public"; pg_restore -d restore_one --no-owner "$W/restore/A.dump"
psql -q -d prod <<SQL
begin;
create extension if not exists dblink;
insert into companies select * from dblink('dbname=restore_one host=$W/pg port=55432 user=postgres','select id,name,nip,deleted_at from companies where id=''c2''') as t(id text,name text,nip text,deleted_at timestamptz);
insert into company_users select * from dblink('dbname=restore_one host=$W/pg port=55432 user=postgres','select company_id,user_id,role from company_users where company_id=''c2''') as t(company_id text,user_id text,role text);
insert into sales_invoices select * from dblink('dbname=restore_one host=$W/pg port=55432 user=postgres','select id,company_id,number,gross,ksef_number from sales_invoices where company_id=''c2''') as t(id int,company_id text,number text,gross numeric,ksef_number text);
insert into bank_transactions select * from dblink('dbname=restore_one host=$W/pg port=55432 user=postgres','select id,company_id,amount,title from bank_transactions where company_id=''c2''') as t(id int,company_id text,amount numeric,title text);
insert into documents select * from dblink('dbname=restore_one host=$W/pg port=55432 user=postgres','select id,company_id,file_path,sha256,file_size from documents where company_id=''c2''') as t(id int,company_id text,file_path text,sha256 text,file_size bigint);
commit;
SQL
eq "$(q prod "select count(*) from sales_invoices where company_id='c2'")" "$(q restore_one "select count(*) from sales_invoices where company_id='c2'")" && ok "firma c2 odtworzona z kopii A (faktury)" || bad "firma c2"
eq "$before_c1" "$(q prod "select count(*)||':'||sum(gross) from sales_invoices where company_id='c1'")" && ok "dane firmy c1 nienaruszone przy odtwarzaniu c2" || bad "c1 naruszona"
echo; echo "WYNIK: PASS=$PASS FAIL=$FAIL" | tee -a "$R"
du -sh "$W/vault/A" | sed 's/^/rozmiar kopii A: /' | tee -a "$R"
python3 -c "import json;m=json.load(open('$W/vault/A/manifest.json'));print('czas kopii A [ms]:',m['duration_ms'])" | tee -a "$R"
$PGB/pg_ctl -D "$W/pg/data" stop -m fast >/dev/null
[ "$FAIL" -eq 0 ]
