# Enable Banking (Open Banking PSD2)

Etap 1 (ten katalog): **AIS – tylko odczyt**. Lista banków, autoryzacja w banku, sesja, salda, transakcje → istniejący moduł wyciągów (`lib/bank/save.ts`, blokada duplikatów `lib/bank/dedupe.ts`, dopasowanie do faktur `lib/bank/matching.ts`, `purchase.ts`).

| Plik | Rola |
|---|---|
| `config.ts` | zmienne środowiskowe, PEM, adres callback |
| `jwt.ts` | JWT RS256 (`kid` = Application ID, max 24 h) |
| `client.ts` | wywołania API (tylko serwer) |
| `map.ts` | Enable Banking → `ParsedTx`, saldo, ważność zgody (bez bazy, testy: `tests/enable-banking.test.ts`) |
| `server.ts` | połączenie, callback, synchronizacja, odłączenie, cron |
| `countries.ts` | kraje w wyborze banku (PL pierwszy, w misk-sk SK pierwszy) |

Trasy: `app/api/enable-banking/*`, cron `app/api/cron/bank-sync` (co 6 h = max 4 pobrania/dobę bez użytkownika). Baza: `scripts/186-enable-banking-ais.sql` (+ROLLBACK).

Bezpieczeństwo: klucz prywatny tylko w `ENABLE_BANKING_PRIVATE_KEY` (Vercel), session_id szyfrowany AES-256-GCM (`seal.ts`), `state` jednorazowy (w bazie tylko SHA-256), ważny 1 h i przypięty do osoby, która zaczęła łączenie. Dostęp: uprawnienie `bank` w firmie (`guardCompany`). Rejestr działań: `bank_connection_events`.

## Etap 2 – PIS (nie wdrożone)
- Osobne uprawnienia: `bank_payments_prepare` (przygotowanie) i `bank_payments_initiate` (przekazanie do banku) – dziś jest tylko `bank` (podgląd i połączenie).
- `POST /payments` w Enable Banking przyjmuje listę `credit_transfer_transaction` (paczka do `max_transactions` banku); produkcyjnie wymaga licencji PISP po stronie Enable Banking/umowy.
- Każdy przelew: rekord z `idempotency_key` (faktura + kwota + rachunek), status, link do autoryzacji w banku; bez automatycznego wysyłania przez AI.
- Gdy bank nie ma paczek przez API: plik Elixir-O (`lib/bank/elixir.ts` już istnieje) albo ISO 20022 pain.001.
