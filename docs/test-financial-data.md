# Dane testowe finansowe

## Opis

Ten dokument opisuje dane testowe finansowe dodane do bazy danych w celu testowania funkcji WhatsApp AI i panelu księgowej.

## Batch ID

```
seed_financial_last_3_months_v1
```

Wszystkie dane testowe są oznaczone:
- `is_test_data = true`
- `test_batch_id = 'seed_financial_last_3_months_v1'`

## Okres danych

Dane obejmują **3 miesiące**:
- **2026-05** (bieżący) - statusy: `pending`, `waiting_documents`, `incomplete`
- **2026-04** (poprzedni) - statusy: `paid`, `partially_paid`, `settlement_ready`
- **2026-03** (najstarszy) - statusy: `paid`, `overdue`, `closed`

## Tabele z danymi testowymi

### tax_obligations

Zobowiązania podatkowe dla każdej firmy:

| Typ | Kwota | Termin płatności | Uwagi |
|-----|-------|------------------|-------|
| ZUS | 1 600 - 3 200 zł | 20. następnego miesiąca | Dla wszystkich firm |
| ZUS_SPOLKA | 960 - 1 920 zł | 20. następnego miesiąca | Tylko dla spółek |
| VAT | 800 - 12 000 zł | 25. następnego miesiąca | Dla wszystkich firm |
| PIT | 500 - 7 000 zł | 20. następnego miesiąca | Dla JDG |
| CIT | 1 000 - 15 000 zł | 20. następnego miesiąca | Dla spółek |
| PPK | 250 - 1 000 zł | 15. następnego miesiąca | ~25% firm |
| PFRON | 500 - 2 500 zł | 20. następnego miesiąca | ~15% firm |

### monthly_accounting_periods

Okresy rozliczeniowe dla każdej firmy i miesiąca:
- `received_documents`: 5-45 dokumentów
- `missing_documents`: 0-5 dokumentów
- `status`: zależny od miesiąca

## Firmy kwalifikujące się jako spółki (CIT)

Firmy z nazwą zawierającą:
- "Sp. z o.o."
- "S.A."
- "spółka"
- "TASK"
- "Goldfish"
- "RAMA"
- "Szoszoni"

Pozostałe firmy są traktowane jako JDG (PIT).

## Przykładowe pytania do testowania AI

Dane umożliwiają odpowiedzi na pytania:

1. **ZUS**: "Ile mam ZUS do zapłaty?"
2. **VAT**: "Ile VAT za ten miesiąc?"
3. **PIT/CIT**: "Jaki PIT/CIT mam zapłacić?"
4. **Zaległości**: "Czy mam zaległości?", "Co jest nieopłacone?"
5. **Dokumenty**: "Jakie dokumenty brakuje?"
6. **Status miesiąca**: "Czy miesiąc jest zamknięty?"
7. **Przychody/koszty**: "Ile było przychodu/kosztów?"

## Jak uruchomić seed

1. **Migracja** (jednorazowo):
   ```sql
   -- Uruchom w Supabase SQL Editor
   \i scripts/migrate-test-data-flags.sql
   ```

2. **Seed danych**:
   ```sql
   -- Uruchom w Supabase SQL Editor
   \i scripts/seed-financial-test-data-last-3-months.sql
   ```

## Jak usunąć dane testowe

```sql
-- Uruchom w Supabase SQL Editor
\i scripts/delete-financial-test-data.sql
```

Lub ręcznie:
```sql
DELETE FROM tax_obligations 
WHERE is_test_data = true 
AND test_batch_id = 'seed_financial_last_3_months_v1';

DELETE FROM monthly_accounting_periods 
WHERE is_test_data = true 
AND test_batch_id = 'seed_financial_last_3_months_v1';
```

## Bezpieczeństwo

- Dane testowe **NIE** wpływają na prawdziwe dane produkcyjne
- Seed jest **idempotentny** - można go uruchamiać wielokrotnie
- Usuwanie usuwa **TYLKO** dane z matching `is_test_data` i `test_batch_id`
- Prawdziwe dane klientów pozostają nietknięte

## Uwagi

- Kwoty są generowane losowo w podanych zakresach
- Statusy zależą od miesiąca (starsze = częściej opłacone)
- Niektóre firmy mają celowo zaległości (`overdue`) do testowania alertów
- PPK i PFRON są dodawane tylko dla części firm (~25% i ~15%)
