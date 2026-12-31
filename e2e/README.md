# Testy e2e w przeglądarce

Pięć głównych ścieżek właściciela firmy na prawdziwej aplikacji (`next build` + `next start`):
logowanie (też błędne hasło i okno zgody na politykę prywatności), faktura sprzedaży, zakupy, rachunki firmy, listy płac.
Każdy test pada także przy błędzie JavaScript na stronie.

Baza to pusta kopia schematu (`db/schemat-public.sql` albo `pg_dump --schema-only`) z fikcyjną firmą z `e2e/seed.mjs`.
Supabase udaje PostgREST + `e2e/proxy.mjs` (tylko `/rest/v1`; storage, auth i realtime odpowiadają 404).
Sekrety (JWT, `SESSION_SECRET`, hasło) losuje każde uruchomienie – nic nie trafia do bazy produkcyjnej.

## W GitHub Actions

Workflow „Testy e2e” przy każdym PR do `main`. Przy błędzie raport ze zrzutami ekranu i śladami jest w artefakcie `raport-e2e`.

## Lokalnie

```bash
# pusta baza Postgres + schemat
export TEST_DB_URL=postgresql://postgres@localhost/misk_e2e
SCHEMA_FILE=db/schemat-public.sql bash -c 'source .github/scripts/baza-testowa.sh && przygotuj_baze'
pnpm exec playwright install chromium
bash .github/scripts/e2e.sh          # E2E_SKIP_BUILD=1 – bez ponownego next build
```

Nowy test dopisz w `e2e/*.spec.ts`; potrzebne dane dodaj w `e2e/seed.mjs` (tylko fikcyjne).
