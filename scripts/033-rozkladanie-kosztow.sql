-- 033: sposób rozłożenia kosztu w zestawieniach panelu klienta (koszty ogólne na miesiąc)
--   cost_spread: 'one_time' (jednorazowy), 'monthly' (stały miesięczny), 'spread' (rozłożony na N miesięcy);
--                NULL = wartość domyślna (faktura: jak w kategorii; kategoria: z nazwy, np. „Ubezpieczenia” = 12 miesięcy)
--   spread_months: N przy 'spread'
--   spread_start (tylko faktura): początek okresu, np. ochrony polisy; NULL = data faktury
-- Tylko dodaje kolumny, nie zmienia danych. Można uruchomić wielokrotnie.
-- Wycofanie: 033-rozkladanie-kosztow-ROLLBACK.sql
BEGIN;

ALTER TABLE public.invoice_categories
  ADD COLUMN IF NOT EXISTS cost_spread text,
  ADD COLUMN IF NOT EXISTS spread_months smallint;

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS cost_spread text,
  ADD COLUMN IF NOT EXISTS spread_months smallint,
  ADD COLUMN IF NOT EXISTS spread_start date;

ALTER TABLE public.invoice_categories DROP CONSTRAINT IF EXISTS invoice_categories_cost_spread_check;
ALTER TABLE public.invoice_categories ADD CONSTRAINT invoice_categories_cost_spread_check
  CHECK (cost_spread IS NULL OR cost_spread IN ('one_time', 'monthly', 'spread'));
ALTER TABLE public.invoice_categories DROP CONSTRAINT IF EXISTS invoice_categories_spread_months_check;
ALTER TABLE public.invoice_categories ADD CONSTRAINT invoice_categories_spread_months_check
  CHECK (spread_months IS NULL OR spread_months BETWEEN 1 AND 60);

ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_cost_spread_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_cost_spread_check
  CHECK (cost_spread IS NULL OR cost_spread IN ('one_time', 'monthly', 'spread'));
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_spread_months_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_spread_months_check
  CHECK (spread_months IS NULL OR spread_months BETWEEN 1 AND 60);

COMMIT;
