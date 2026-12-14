-- ROLLBACK 267: usuwa oznaczenie „Prywatny zakup – do zwrotu firmie” (kolumny, trigger, funkcję).
-- Uwaga: dane o prywatnych zakupach (kto, rozliczone) przepadają; faktury wracają do zwykłych zakupów (niezaksięgowane).
DROP TRIGGER IF EXISTS trg_private_purchase_not_booked ON public.ksef_imported_invoices;
DROP FUNCTION IF EXISTS public.misk_private_purchase_not_booked();
DROP INDEX IF EXISTS public.idx_ksef_imported_invoices_private;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_private_by_check;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_private_status_check;
ALTER TABLE public.ksef_imported_invoices
  DROP COLUMN IF EXISTS private_settled_at,
  DROP COLUMN IF EXISTS private_marked_by,
  DROP COLUMN IF EXISTS private_marked_at,
  DROP COLUMN IF EXISTS private_by,
  DROP COLUMN IF EXISTS private_status;
