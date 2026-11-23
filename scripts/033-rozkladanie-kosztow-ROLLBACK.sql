-- Wycofanie 033: usuwa ustawienia rozłożenia kosztów (kategorie i faktury).
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
BEGIN;
ALTER TABLE public.invoice_categories
  DROP COLUMN IF EXISTS cost_spread,
  DROP COLUMN IF EXISTS spread_months;
ALTER TABLE public.ksef_imported_invoices
  DROP COLUMN IF EXISTS cost_spread,
  DROP COLUMN IF EXISTS spread_months,
  DROP COLUMN IF EXISTS spread_start;
COMMIT;
