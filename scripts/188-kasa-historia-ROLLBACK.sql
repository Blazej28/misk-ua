-- Wycofanie 188 (UA): usuwa z bazy wpisy oznaczone jako usunięte (historia) i kolumny deleted_at / deleted_by,
-- przywraca unikalne indeksy z 187. Aktywne wpisy kasy zostają.
BEGIN;
DELETE FROM public.company_cash_entries WHERE deleted_at IS NOT NULL;
DROP INDEX IF EXISTS public.uq_company_cash_entries_opening_live;
DROP INDEX IF EXISTS public.uq_company_cash_entries_ref_live;
DROP INDEX IF EXISTS public.idx_company_cash_entries_history;
ALTER TABLE public.company_cash_entries DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE public.company_cash_entries DROP COLUMN IF EXISTS deleted_by;
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_cash_entries_opening ON public.company_cash_entries(company_id) WHERE kind = 'opening';
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_cash_entries_ref ON public.company_cash_entries(company_id, ref_type, ref_id) WHERE kind IN ('include', 'exclude');
COMMIT;
