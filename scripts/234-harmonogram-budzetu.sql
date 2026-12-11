-- 234 (UA): Harmonogram budżetu projektu i adres realizacji
--   project_budget_lines.start_date / end_date: termin etapu (harmonogram, kalendarz, .ics)
--   project_budget_lines.progress_pct: zaawansowanie prac w % (prognoza kosztu na koniec)
--   project_budget_lines.responsible: kto odpowiada za etap
--   projects.site_address: adres realizacji (mapa na karcie projektu)
-- Nie zmienia istniejących danych. Można uruchomić wielokrotnie. Wycofanie: 234-harmonogram-budzetu-ROLLBACK.sql
BEGIN;

ALTER TABLE public.project_budget_lines ADD COLUMN IF NOT EXISTS start_date date;
ALTER TABLE public.project_budget_lines ADD COLUMN IF NOT EXISTS end_date date;
ALTER TABLE public.project_budget_lines ADD COLUMN IF NOT EXISTS progress_pct numeric(5,2) NOT NULL DEFAULT 0;
ALTER TABLE public.project_budget_lines ADD COLUMN IF NOT EXISTS responsible text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_budget_lines_progress_check') THEN
    ALTER TABLE public.project_budget_lines
      ADD CONSTRAINT project_budget_lines_progress_check CHECK (progress_pct >= 0 AND progress_pct <= 100);
  END IF;
END $$;

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS site_address text;

COMMIT;
