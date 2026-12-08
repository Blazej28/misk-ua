-- 187 (UA, baza misk-ua): Stan kasy (gotówka w firmie) – Rachunki firmy → zakładka „Каса”.
--   Saldo liczy się samo z faktur i wyciągów (zakupy gotówką −, sprzedaż gotówką +, wypłaty z bankomatu +,
--   wpłaty gotówki na rachunek −). W tej tabeli są tylko wpisy użytkownika:
--     opening – stan początkowy (jeden na firmę), in / out – ręczna wpłata do kasy (KP) / wypłata z kasy (KW),
--     exclude – „Nie licz” pozycji policzonej automatycznie, include – „Licz do kasy” operacji z wyciągu.
-- Zmiana wyłącznie addytywna. Można uruchomić wielokrotnie. Wycofanie: 187-stan-kasy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.company_cash_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('opening', 'in', 'out', 'include', 'exclude')),
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  amount numeric(15,2) NOT NULL DEFAULT 0,
  description text,
  ref_type text CHECK (ref_type IS NULL OR ref_type IN ('bank_tx', 'purchase', 'sale_payment', 'sale_invoice', 'ksef_sale', 'document')),
  ref_id text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_cash_entries_company ON public.company_cash_entries(company_id, entry_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_cash_entries_opening ON public.company_cash_entries(company_id) WHERE kind = 'opening';
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_cash_entries_ref ON public.company_cash_entries(company_id, ref_type, ref_id) WHERE kind IN ('include', 'exclude');

ALTER TABLE public.company_cash_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_cash_entries FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on company_cash_entries" ON public.company_cash_entries;
CREATE POLICY "Service role full access on company_cash_entries"
  ON public.company_cash_entries FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
