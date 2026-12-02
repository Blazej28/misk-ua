-- 127: Zwroty wydatków pracownikom (Faktury → Zakupy → „Do zwrotu (karta)” → „Zestawienie zwrotów”)
--   ksef_imported_invoices.refund_to: komu zwrócić – 'u:<id użytkownika>' (osoba z zespołu) albo 'e:<id pracownika z Kadr>';
--     NULL = domyślnie osoba, która przesłała dokument (submitted_by).
--   ksef_imported_invoices.refunded_at: dzień oznaczenia „Zwrócono”.
--   expense_refund_payees: dane do przelewu zwrotu dla osoby (nazwa, rachunek, e-mail, telefon).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 127-zwroty-pracownikom-ROLLBACK.sql
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS refund_to text CHECK (refund_to IS NULL OR refund_to ~ '^[ue]:[A-Za-z0-9_-]{1,64}$'),
  ADD COLUMN IF NOT EXISTS refunded_at date;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_refund ON public.ksef_imported_invoices(company_id, refund_status) WHERE refund_status IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.expense_refund_payees (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  person_key text NOT NULL CHECK (person_key ~ '^[ue]:[A-Za-z0-9_-]{1,64}$'),
  name text NOT NULL,
  bank_account text,
  email text,
  phone text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, person_key)
);
ALTER TABLE public.expense_refund_payees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_refund_payees FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on expense_refund_payees" ON public.expense_refund_payees;
CREATE POLICY "Service role full access on expense_refund_payees" ON public.expense_refund_payees FOR ALL TO service_role USING (true) WITH CHECK (true);
