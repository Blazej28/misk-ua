-- Wycofanie 234: usuwa terminy, zaawansowanie i osobę z pozycji budżetu oraz adres realizacji projektu.
BEGIN;
ALTER TABLE public.project_budget_lines DROP CONSTRAINT IF EXISTS project_budget_lines_progress_check;
ALTER TABLE public.project_budget_lines DROP COLUMN IF EXISTS responsible;
ALTER TABLE public.project_budget_lines DROP COLUMN IF EXISTS progress_pct;
ALTER TABLE public.project_budget_lines DROP COLUMN IF EXISTS end_date;
ALTER TABLE public.project_budget_lines DROP COLUMN IF EXISTS start_date;
ALTER TABLE public.projects DROP COLUMN IF EXISTS site_address;
COMMIT;
