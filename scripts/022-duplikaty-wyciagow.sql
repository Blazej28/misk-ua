-- ============================================================
-- 022: Blokada duplikatów operacji z wyciągów — niezależna od formatu (MT940, camt, CSV, PDF)
--   bank_imports.file_hash      – SHA-256 pliku (informacja „ten plik był już wgrany”)
--   bank_imports.account_number – numer rachunku z wyciągu (26 cyfr)
--   bank_transactions.dedupe_key – nowy klucz: v2|rachunek|data|kwota|waluta#n
--     (n = który raz identyczna operacja występuje tego dnia; tytuł nie wchodzi do klucza,
--      bo różne formaty i odczyt PDF zapisują go inaczej). Ta sama formuła co w lib/bank/dedupe.ts.
--   bank_transactions.dedupe_key_v1 – poprzedni klucz (do wycofania: 022-duplikaty-wyciagow-ROLLBACK.sql)
-- Niczego nie usuwa. Istniejące duplikaty dostają kolejne numery (#2, #3…) — raport: 022-duplikaty-raport.sql.
-- Idempotentny.
-- ============================================================
BEGIN;
ALTER TABLE public.bank_imports ADD COLUMN IF NOT EXISTS file_hash text;
ALTER TABLE public.bank_imports ADD COLUMN IF NOT EXISTS account_number text;
CREATE INDEX IF NOT EXISTS idx_bank_imports_file_hash ON public.bank_imports(company_id, file_hash) WHERE file_hash IS NOT NULL;
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS dedupe_key_v1 text;

-- Numer rachunku dla dotychczasowych importów PDF (nazwa pliku banku zawiera 26 cyfr rachunku)
UPDATE public.bank_imports
SET account_number = substring(file_name from '(\d{26})')
WHERE account_number IS NULL AND file_name ~ '\d{26}';

WITH base AS (
  SELECT t.id, t.company_id, t.booking_date, t.amount, upper(t.currency) AS cur, t.created_at,
    right(regexp_replace(coalesce(i.account_number, ''), '\D', '', 'g'), 26) AS acc_imp,
    right(regexp_replace(coalesce(a.account_number, ''), '\D', '', 'g'), 26) AS acc_bank
  FROM public.bank_transactions t
  LEFT JOIN public.bank_imports i ON i.id = t.import_id
  LEFT JOIN public.company_bank_accounts a ON a.id = t.bank_account_id
), acc AS (
  SELECT *, CASE WHEN length(acc_imp) >= 10 THEN acc_imp WHEN length(acc_bank) >= 10 THEN acc_bank ELSE '-' END AS acc
  FROM base
), k AS (
  SELECT id,
    'v2|' || acc || '|' || to_char(booking_date, 'YYYY-MM-DD') || '|' || trim(to_char(amount, 'FM999999999999990.00')) || '|' || cur
      || '#' || row_number() OVER (PARTITION BY company_id, acc, booking_date, amount, cur ORDER BY created_at, id) AS key
  FROM acc
)
UPDATE public.bank_transactions t
SET dedupe_key_v1 = coalesce(t.dedupe_key_v1, t.dedupe_key), dedupe_key = k.key
FROM k
WHERE k.id = t.id AND t.dedupe_key IS DISTINCT FROM k.key;
COMMIT;
