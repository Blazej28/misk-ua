-- 188 (UA, baza misk-ua): Kasa – historia zmian. Wpisy w company_cash_entries nie są już kasowane: usunięcie i zastąpienie
--   (nowy stan początkowy, zmiana „Nie licz”/„Licz do kasy”) ustawia deleted_at / deleted_by, a wpis zostaje
--   w „Historii zmian kasy” (kto, kiedy, ile). „Ustaw aktualny stan” zapisuje korektę in/out o różnicę.
-- Zmiana addytywna. Można uruchomić wielokrotnie. Wycofanie: 188-kasa-historia-ROLLBACK.sql
BEGIN;
ALTER TABLE public.company_cash_entries ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.company_cash_entries ADD COLUMN IF NOT EXISTS deleted_by text;
DROP INDEX IF EXISTS public.uq_company_cash_entries_opening;
DROP INDEX IF EXISTS public.uq_company_cash_entries_ref;
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_cash_entries_opening_live ON public.company_cash_entries(company_id) WHERE kind = 'opening' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_cash_entries_ref_live ON public.company_cash_entries(company_id, ref_type, ref_id) WHERE kind IN ('include', 'exclude') AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_company_cash_entries_history ON public.company_cash_entries(company_id, created_at DESC);
COMMIT;
