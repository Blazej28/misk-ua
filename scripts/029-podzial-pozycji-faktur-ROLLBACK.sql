-- Wycofanie 029: usuwa podział faktur na pozycje.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
-- Faktury z podziałem wracają do „Koszt ogólny” (projekt pusty); przypisania pozycji są tracone.
BEGIN;
DROP TABLE IF EXISTS public.invoice_line_allocations;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS cost_split;
COMMIT;
