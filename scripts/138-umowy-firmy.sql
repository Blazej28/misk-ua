-- 138: Umowy firmy w jednym miejscu (Dokumenty i księgowość → Umowy).
--  * company_contracts: umowy dodane w „Umowy” z kategorią (najem, klienci, dostawcy i media, dokumenty własne, inne),
--    opcjonalnie przypięte do projektu (wtedy widać je też w karcie projektu).
--  Umowy z projektów (project_contracts), z Kadr i leasingi nie są kopiowane – ekran „Umowy” czyta je z ich tabel.
-- Tylko dodaje tabelę, nic nie kasuje. Można uruchomić wielokrotnie. Wycofanie: 138-umowy-firmy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.company_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'other' CHECK (category IN ('lease', 'client', 'supplier', 'own', 'other')),
  utility text CHECK (utility IS NULL OR utility IN ('power', 'water', 'gas', 'heating', 'waste', 'phone', 'internet', 'insurance', 'other')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  counterparty_name text,
  counterparty_nip text,
  contract_number text,
  contract_date date,
  valid_from date,
  valid_to date,
  amount numeric(14,2),
  amount_period text CHECK (amount_period IS NULL OR amount_period IN ('once', 'month', 'quarter', 'year')),
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  notes text,
  file_name text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_contracts_company ON public.company_contracts(company_id, category);
CREATE INDEX IF NOT EXISTS idx_company_contracts_project ON public.company_contracts(project_id) WHERE project_id IS NOT NULL;

-- Dostęp tylko przez API aplikacji (service_role)
ALTER TABLE public.company_contracts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_contracts FROM anon, authenticated;
GRANT ALL ON public.company_contracts TO service_role;
DROP POLICY IF EXISTS "Service role full access on company_contracts" ON public.company_contracts;
CREATE POLICY "Service role full access on company_contracts" ON public.company_contracts FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
