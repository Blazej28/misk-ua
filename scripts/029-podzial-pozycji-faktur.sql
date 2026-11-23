-- ============================================================
-- 029: Podział faktury zakupowej na pozycje („KILKA” projektów)
--   ksef_imported_invoices.cost_split: true = projekt i kategoria przypisane do każdej pozycji osobno
--   invoice_line_allocations: pozycje faktury (z XML KSeF) z własnym projektem i kategorią
-- Zestawienia kosztów projektów liczą wtedy kwoty z pozycji.
-- Idempotentny. Wycofanie: 029-podzial-pozycji-faktur-ROLLBACK.sql
-- ============================================================
BEGIN;

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS cost_split boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.invoice_line_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  invoice_id uuid NOT NULL REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  name text NOT NULL DEFAULT '',
  quantity text,
  unit text,
  vat_rate text,
  net_amount numeric(15,2) NOT NULL DEFAULT 0,
  gross_amount numeric(15,2) NOT NULL DEFAULT 0,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  category_id uuid REFERENCES public.invoice_categories(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_ila_project ON public.invoice_line_allocations(project_id);
CREATE INDEX IF NOT EXISTS idx_ila_category ON public.invoice_line_allocations(category_id);
CREATE INDEX IF NOT EXISTS idx_ila_company ON public.invoice_line_allocations(company_id);

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę i uprawnienia.
ALTER TABLE public.invoice_line_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_line_allocations FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on invoice_line_allocations" ON public.invoice_line_allocations;
CREATE POLICY "Service role full access on invoice_line_allocations"
  ON public.invoice_line_allocations FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
