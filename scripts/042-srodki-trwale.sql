-- 042: Ewidencja środków trwałych i WNiP oraz zmiany wartości (ulepszenia)
--   fixed_assets: składnik majątku (KŚT, data przyjęcia, wartość, metoda i stawka amortyzacji, limit dla aut,
--                 powiązana faktura z KSeF, umorzenie przeniesione z innego programu, likwidacja / sprzedaż)
--   fixed_asset_changes: ulepszenia zwiększające wartość początkową
-- Odpisy liczy aplikacja (plan amortyzacji), trafiają do KPiR i do pełnej księgowości.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 042-srodki-trwale-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'st' CHECK (kind IN ('st', 'wnip')),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  inventory_number text,
  kst text,
  acquisition_date date,
  commissioning_date date NOT NULL,
  document_number text,
  ksef_invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL,
  initial_value numeric(15,2) NOT NULL CHECK (initial_value >= 0),
  method text NOT NULL DEFAULT 'linear' CHECK (method IN ('linear', 'degressive', 'one_time', 'none')),
  rate numeric(6,2) NOT NULL DEFAULT 20 CHECK (rate >= 0 AND rate <= 100),
  degressive_factor numeric(3,1),
  opening_depreciation numeric(15,2) NOT NULL DEFAULT 0,
  opening_month text CHECK (opening_month IS NULL OR opening_month ~ '^\d{4}-\d{2}$'),
  cost_limit numeric(15,2),
  liquidation_date date,
  liquidation_reason text,
  location text,
  person_responsible text,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fixed_assets_company ON public.fixed_assets(company_id);

CREATE TABLE IF NOT EXISTS public.fixed_asset_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.fixed_assets(id) ON DELETE CASCADE,
  change_date date NOT NULL,
  amount numeric(15,2) NOT NULL,
  document_number text,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fixed_asset_changes_asset ON public.fixed_asset_changes(asset_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fixed_assets', 'fixed_asset_changes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

COMMIT;
