-- 047: wszystkie kody PKD firmy z CEIDG / KRS i wyniki sprawdzenia AI, czy usługi z faktur mieszczą się w PKD.
-- Cofnięcie: scripts/047-pkd-z-rejestrow-ROLLBACK.sql

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS pkd_codes jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS pkd_source text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS pkd_updated_at timestamptz;

CREATE TABLE IF NOT EXISTS public.pkd_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  trigger text NOT NULL DEFAULT 'manual' CHECK (trigger IN ('manual', 'cron')),
  checked_by text,
  period_from date,
  period_to date,
  services_count integer NOT NULL DEFAULT 0,
  issues_count integer NOT NULL DEFAULT 0,
  result jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS pkd_checks_company_idx ON public.pkd_checks (company_id, checked_at DESC);
ALTER TABLE public.pkd_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on pkd_checks" ON public.pkd_checks;
CREATE POLICY "Service role full access on pkd_checks" ON public.pkd_checks FOR ALL TO service_role USING (true) WITH CHECK (true);
