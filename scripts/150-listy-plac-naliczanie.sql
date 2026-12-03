-- 150: automatyczne listy płac i edytowalne parametry płacowe
--  * employees: pit2 (PIT-2 złożony), ppk, elevated_costs (koszty 300 zł), youth_relief (ulga dla młodych), student (zleceniobiorca do 26 lat)
--  * payroll_entries.details: rozpisanie naliczenia (linie, ostrzeżenia, podstawy narastające)
--  * legal_params: stawki i limity na rok (kind 'payroll'), zmiany względem przepisów zapisuje superadmin
-- Nie zmienia istniejących danych. Wycofanie: scripts/150-listy-plac-naliczanie-ROLLBACK.sql
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS pit2 boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ppk boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS elevated_costs boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS youth_relief boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS student boolean NOT NULL DEFAULT false;
ALTER TABLE public.payroll_entries ADD COLUMN IF NOT EXISTS details jsonb;
CREATE TABLE IF NOT EXISTS public.legal_params (
  kind text NOT NULL,
  year int NOT NULL,
  values jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, year)
);
ALTER TABLE public.legal_params ENABLE ROW LEVEL SECURITY;
