#!/usr/bin/env bash
# Testy e2e w przeglądarce (przegląd architektury, etap 3): prawdziwa aplikacja (next build + next start)
# na pustej bazie testowej z kopią schematu. Supabase udaje PostgREST + e2e/proxy.mjs. Bez sieci do produkcji.
#
# Wymaga: TEST_DB_URL (pusta baza, schemat już wgrany – przygotuj_baze z baza-testowa.sh), pnpm install,
# przeglądarki Playwright. Opcje: E2E_SKIP_BUILD=1 (użyj istniejącego .next), E2E_PORT (domyślnie 3000).
set -euo pipefail
: "${TEST_DB_URL:?brak TEST_DB_URL}"
cd "$(dirname "$0")/../.."
WORK=$(mktemp -d)
PORT=${E2E_PORT:-3000}
PIDS=()
sprzataj() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap sprzataj EXIT

# 1) PostgREST (przypięta wersja i suma kontrolna). Od 18.12.2026 v14.5 – zachowuje się jak Supabase na produkcji:
#    12.2.x–14.3 odrzucały UPDATE z .or() na kolumnie spoza .select() („column … does not exist”), więc testy nie
#    widziały blokad zajęcia (Wystaw fakturę, wysyłka KSeF, odczyt zdjęć) – red team 18.12.2026, LAB-01.
PGRST_VER=v14.5
PGRST_SHA=ab5cc7e974d4940447991804588cfb8b3f7b2c57b691f0905df04d51ede69470
if ! command -v postgrest >/dev/null; then
  curl -fsSL -o "$WORK/p.tar.xz" \
    "https://github.com/PostgREST/postgrest/releases/download/$PGRST_VER/postgrest-$PGRST_VER-linux-static-x86-64.tar.xz"
  echo "$PGRST_SHA  $WORK/p.tar.xz" | sha256sum -c -
  tar -xJf "$WORK/p.tar.xz" -C "$WORK"
  export PATH="$WORK:$PATH"
fi

# 2) Jednorazowe sekrety tylko dla tego uruchomienia
rnd() { node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"; }
JWT_SECRET=$(rnd)
jwt() {
  JWT_SECRET="$JWT_SECRET" node -e '
    const c = require("crypto"), b = o => Buffer.from(JSON.stringify(o)).toString("base64url")
    const h = b({ alg: "HS256", typ: "JWT" }), p = b({ role: process.argv[1], iss: "e2e" })
    const s = c.createHmac("sha256", process.env.JWT_SECRET).update(h + "." + p).digest("base64url")
    console.log(h + "." + p + "." + s)' "$1"
}
cat > "$WORK/pgrst.conf" <<CONF
db-uri = "$TEST_DB_URL"
db-schemas = "public"
db-anon-role = "anon"
db-extra-search-path = "public, extensions"
jwt-secret = "$JWT_SECRET"
server-port = 3001
CONF
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export NEXT_PUBLIC_SUPABASE_ANON_KEY=$(jwt anon)
export SUPABASE_SERVICE_ROLE_KEY=$(jwt service_role)
# Odczyt z tokenem użytkownika (J-01, lib/supabase/user-client.ts) – ten sam sekret co PostgREST
export SUPABASE_JWT_SECRET=$JWT_SECRET
export SESSION_SECRET=$(rnd)
export CRON_SECRET=$(rnd)
export NEXT_PUBLIC_APP_URL=http://localhost:$PORT
# Testy czytają napisy źródłowe (polskie) – components/language-provider.tsx
export NEXT_PUBLIC_E2E_SOURCE_TEXTS=1
export MISK_PWNED_CHECK=0
export MISK_SUPERADMIN_2FA=off
export NEXT_TELEMETRY_DISABLED=1
export E2E_PASSWORD=${E2E_PASSWORD:-$(rnd)Aa!}

# 3) PostgREST, proxy, dane testowe
postgrest "$WORK/pgrst.conf" > "$WORK/pgrst.log" 2>&1 &
PIDS+=($!)
node e2e/proxy.mjs > "$WORK/proxy.log" 2>&1 &
PIDS+=($!)
node e2e/seed.mjs

# 4) Aplikacja
[ "${E2E_SKIP_BUILD:-}" = 1 ] || pnpm exec next build
# Node zamyka bezczynne połączenie po 5 s; klient API Playwrighta potrafił użyć go w tej samej chwili (ECONNRESET przy logowaniu)
pnpm exec next start -p "$PORT" --keepAliveTimeout 120000 > "$WORK/next.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 60); do
  curl -fs -o /dev/null "http://localhost:$PORT/login" && break
  sleep 1
done
curl -fs -o /dev/null "http://localhost:$PORT/login" || { tail -50 "$WORK/next.log"; exit 1; }

# 5) Testy. Zapis śladu (trace) zwalnia każdy test, więc robi go dopiero powtórka samych nieudanych testów.
#    Powtórka służy tylko do raportu: wynik zawsze zostaje czerwony. Zrzuty z pierwszej próby są w e2e-raport/pierwsza-proba.
export E2E_BASE_URL="http://localhost:$PORT"
pnpm exec playwright test --trace off || {
  if [ -f test-results/.last-run.json ]; then
    mkdir -p e2e-raport
    rm -rf e2e-raport/pierwsza-proba && cp -r test-results e2e-raport/pierwsza-proba
    echo '--- powtórka nieudanych testów ze śladem (tylko do raportu) ---'
    pnpm exec playwright test --last-failed --trace on --reporter=list || true
  fi
  echo '--- next start (koniec logu) ---'; tail -80 "$WORK/next.log"
  echo '--- PostgREST (koniec logu) ---'; tail -30 "$WORK/pgrst.log"
  exit 1
}

# 6) Odczyt z tokenem użytkownika nie może spaść na zapas (service role) – to znaczy, że RLS nie zadziałał
if grep -q '\[rls\]' "$WORK/next.log"; then
  echo '❌ Odczyt z tokenem użytkownika odrzucony przez bazę:'; grep '\[rls\]' "$WORK/next.log" | head -5
  exit 1
fi
