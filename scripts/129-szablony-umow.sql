-- 129: Szablony treści umów firmy (Kadry → Umowy → „Wygeneruj umowę z szablonu” → „Zapisz jako szablon firmy”).
--   Wzory wbudowane (umowa zlecenie, umowa o pracę) są w kodzie (lib/hr/contracts/templates.ts),
--   tu trafiają tylko własne szablony firmy. Treść z polami {{…}}, np. {{pracownik}}.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 129-szablony-umow-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.hr_contract_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('civil_law', 'employment_contract')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 30000),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_contract_templates_company ON public.hr_contract_templates(company_id, kind);
ALTER TABLE public.hr_contract_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_contract_templates FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on hr_contract_templates" ON public.hr_contract_templates;
CREATE POLICY "Service role full access on hr_contract_templates" ON public.hr_contract_templates FOR ALL TO service_role USING (true) WITH CHECK (true);
