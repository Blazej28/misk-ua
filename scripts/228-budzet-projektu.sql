-- 228 (UA): Budżet projektu (Faktury → Projekty → projekt → sekcja „Budżet projektu”)
--   project_budget_lines: pozycje budżetu (plan kosztu) z regułą, skąd liczy się wykonanie:
--     category = koszty z tą kategorią, scope = koszty z tym zakresem prac,
--     expenses = wydatki bez faktur, journal = rachunki z dziennika budowy,
--     labor = robocizna z dziennika (szacunek), manual = kwota wpisana ręcznie
--   projects.budget_revenue: planowana sprzedaż netto (np. wartość umowy lub oferty)
--   projects.budget_offer_id: oferta, z której utworzono budżet
-- Nie zmienia istniejących danych. Można uruchomić wielokrotnie. Wycofanie: 228-budzet-projektu-ROLLBACK.sql
BEGIN;

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS budget_revenue numeric(15,2);
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS budget_offer_id uuid REFERENCES public.sales_offers(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.project_budget_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  company_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('category', 'scope', 'expenses', 'journal', 'labor', 'manual')),
  category_id uuid REFERENCES public.invoice_categories(id) ON DELETE SET NULL,
  scope_id uuid REFERENCES public.invoice_scopes(id) ON DELETE SET NULL,
  planned_amount numeric(15,2) NOT NULL DEFAULT 0 CHECK (planned_amount >= 0),
  actual_manual numeric(15,2),
  sale_amount numeric(15,2),
  quantity numeric(15,4),
  unit text,
  offer_id uuid REFERENCES public.sales_offers(id) ON DELETE SET NULL,
  sort_order int NOT NULL DEFAULT 0,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_budget_lines_project ON public.project_budget_lines(project_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_project_budget_lines_company ON public.project_budget_lines(company_id);

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę, uprawnienia i moduł Projekty.
ALTER TABLE public.project_budget_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_budget_lines FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on project_budget_lines" ON public.project_budget_lines;
CREATE POLICY "Service role full access on project_budget_lines"
  ON public.project_budget_lines FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
