-- 034: zamknięcie miesiąca przez księgową i zmiany po zamknięciu
--  * month_closings: zamknięty (albo ponownie otwarty) miesiąc firmy, z wynikiem w chwili zamknięcia
--    (snapshot: VAT, przychód, koszty, dochód) i stanem dokumentów (items) do porównań
--  * month_closing_changes: dokument dodany, zmieniony albo usunięty po zamknięciu, z wpływem na VAT i podatek
-- Tylko dodaje tabele. Wycofanie: scripts/034-zamkniecie-miesiaca-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.month_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'reopened')),
  closed_at timestamptz NOT NULL DEFAULT now(),
  closed_by text,
  reopened_at timestamptz,
  reopened_by text,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  current_totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  items jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_check_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, month)
);
CREATE INDEX IF NOT EXISTS idx_month_closings_status ON public.month_closings(status);

CREATE TABLE IF NOT EXISTS public.month_closing_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closing_id uuid NOT NULL REFERENCES public.month_closings(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  month text NOT NULL,
  item_key text NOT NULL,
  source text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('added', 'changed', 'removed')),
  label text NOT NULL,
  vat_delta numeric(14,2) NOT NULL DEFAULT 0,
  income_delta numeric(14,2) NOT NULL DEFAULT 0,
  tax_delta numeric(14,2) NOT NULL DEFAULT 0,
  acknowledged_at timestamptz,
  acknowledged_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_month_closing_changes_closing ON public.month_closing_changes(closing_id);
CREATE INDEX IF NOT EXISTS idx_month_closing_changes_open ON public.month_closing_changes(company_id) WHERE acknowledged_at IS NULL;

ALTER TABLE public.month_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.month_closing_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.month_closings FROM anon, authenticated;
REVOKE ALL ON public.month_closing_changes FROM anon, authenticated;
GRANT ALL ON public.month_closings TO service_role;
GRANT ALL ON public.month_closing_changes TO service_role;

COMMIT;
