-- 072: Sprzedaż z kasy fiskalnej (raporty miesięczne / okresowe / dobowe).
--   cash_register_reports: jeden wiersz = jeden raport z kasy (odczytany przez AI ze skanu albo wpisany ręcznie).
--   Kwoty wg stawek w vat_breakdown: [{ "rate": "23"|"8"|"5"|"0"|"zw", "net": 0, "vat": 0, "gross": 0 }].
-- Zmiana wyłącznie addytywna. Można uruchomić wielokrotnie. Wycofanie: 072-sprzedaz-z-kasy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.cash_register_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  report_type text NOT NULL DEFAULT 'monthly' CHECK (report_type IN ('monthly', 'daily', 'periodic', 'summary')),
  period_month text NOT NULL CHECK (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  date_from date NOT NULL,
  date_to date NOT NULL,
  report_number text,
  register_number text,
  receipts_count integer,
  net_total numeric(15,2) NOT NULL DEFAULT 0,
  vat_total numeric(15,2) NOT NULL DEFAULT 0,
  gross_total numeric(15,2) NOT NULL DEFAULT 0,
  vat_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  cancelled_count integer,
  cancelled_total numeric(15,2),
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'to_verify')),
  verification_note text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('ai', 'manual', 'demo')),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cash_register_reports_company ON public.cash_register_reports(company_id, period_month);
CREATE INDEX IF NOT EXISTS idx_cash_register_reports_document ON public.cash_register_reports(document_id);
ALTER TABLE public.cash_register_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_register_reports FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on cash_register_reports" ON public.cash_register_reports;
CREATE POLICY "Service role full access on cash_register_reports"
  ON public.cash_register_reports FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
