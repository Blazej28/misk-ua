-- 153: projekty poza księgami (prywatne, np. remont własnego domu) i ich wydatki bez faktur
-- Nie zmienia istniejących danych. Wycofanie: scripts/153-projekty-poza-ksiegami-ROLLBACK.sql
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS off_books boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.project_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  company_id text NOT NULL,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  title text NOT NULL,
  contractor text,
  payment_method text CHECK (payment_method IN ('cash', 'transfer', 'card', 'other')),
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_expenses_project_idx ON public.project_expenses (project_id, expense_date);
-- Dostęp tylko przez API (service role), jak w tabeli projects
ALTER TABLE public.project_expenses ENABLE ROW LEVEL SECURITY;
