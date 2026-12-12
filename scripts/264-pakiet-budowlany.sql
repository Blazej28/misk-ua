-- 264 (UA): Pakiet dla deweloperów i budowlanki – журнал робіт, прив’язка витрат до позицій, попередження (karta projektu)
--   project_diary_entries: dziennik budowy – zdjęcia i wpisy z panelu, z WhatsAppa i z czatu MiSKi
--     (postęp prac, problem, dostawa, odbiór, notatka), opcjonalnie przy etapie (pozycji budżetu)
--   project_budget_assignments: koszt (faktura, pozycja faktury, wydatek) przypięty do konkretnej pozycji budżetu
--     (kosztorys pozycja po pozycji); cost_key jak w aplikacji: inv:<id>, line:<id>, exp:<id>
--   project_budget_alerts: ostatnie ostrzeżenia i liczby budżetu projektu (prognoza, opóźnienia, gotówka, ROI) –
--     żeby nie powtarzać powiadomień i żeby Panel inwestora nie liczył budżetów od nowa (osobna tabela, poza historią działań)
-- Nie zmienia istniejących danych. Można uruchomić wielokrotnie. Wycofanie: 264-pakiet-budowlany-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.project_diary_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  entry_date date NOT NULL DEFAULT current_date,
  kind text NOT NULL DEFAULT 'progress' CHECK (kind IN ('progress', 'problem', 'delivery', 'inspection', 'note')),
  text text,
  files jsonb NOT NULL DEFAULT '[]'::jsonb,
  budget_line_id uuid REFERENCES public.project_budget_lines(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'panel' CHECK (source IN ('panel', 'whatsapp', 'app')),
  author_id text,
  author_name text,
  whatsapp_message_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_diary_project ON public.project_diary_entries(project_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_project_diary_company ON public.project_diary_entries(company_id);

CREATE TABLE IF NOT EXISTS public.project_budget_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  line_id uuid NOT NULL REFERENCES public.project_budget_lines(id) ON DELETE CASCADE,
  cost_key text NOT NULL CHECK (cost_key ~ '^(inv|line|exp):[0-9a-fA-F-]{36}$'),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_budget_assignments ON public.project_budget_assignments(project_id, cost_key);
CREATE INDEX IF NOT EXISTS idx_project_budget_assignments_line ON public.project_budget_assignments(line_id);

CREATE TABLE IF NOT EXISTS public.project_budget_alerts (
  project_id uuid PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  company_id text NOT NULL,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_budget_alerts_company ON public.project_budget_alerts(company_id);

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę, uprawnienia i moduł Projekty.
ALTER TABLE public.project_diary_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_budget_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_budget_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_diary_entries, public.project_budget_assignments, public.project_budget_alerts FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on project_diary_entries" ON public.project_diary_entries;
CREATE POLICY "Service role full access on project_diary_entries"
  ON public.project_diary_entries FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on project_budget_assignments" ON public.project_budget_assignments;
CREATE POLICY "Service role full access on project_budget_assignments"
  ON public.project_budget_assignments FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on project_budget_alerts" ON public.project_budget_alerts;
CREATE POLICY "Service role full access on project_budget_alerts"
  ON public.project_budget_alerts FOR ALL TO service_role USING (true) WITH CHECK (true);
