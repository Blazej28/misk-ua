-- 043: Roczne zeznania PIT przygotowane przez księgową (PIT-36, 36L, 28, 37, 38) i roczna składka zdrowotna
--   tax_returns: dane wejściowe (działalność z KPiR, PIT-11, ulgi, małżonek, OPP), wynik i status zeznania
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 043-zeznania-roczne-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.tax_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  form text NOT NULL CHECK (form IN ('PIT-36', 'PIT-36L', 'PIT-28', 'PIT-37', 'PIT-38')),
  taxpayer_name text,
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'sent', 'accepted')),
  upo_number text,
  sent_at timestamptz,
  notes text,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tax_returns_company_year ON public.tax_returns(company_id, year);

ALTER TABLE public.tax_returns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_returns FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on tax_returns" ON public.tax_returns;
CREATE POLICY "Service role full access on tax_returns" ON public.tax_returns FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
