-- 045: CIT i zamknięcie roku w pełnej księgowości
--   gl_accounts.tax_flag: konto kosztów niestanowiących KUP (nkup) albo przychodów niepodatkowych (npnp)
--   cit_settings: stawka CIT, sposób zaliczek, strata do odliczenia, estoński CIT — per firma i rok
--   cit_adjustments: korekty podatkowe wpisywane ręcznie (NKUP, NPNP, dodatkowe KUP / przychody, darowizny)
-- Wymaga 044. Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 045-cit-zamkniecie-roku-ROLLBACK.sql
BEGIN;

ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS tax_flag text;
ALTER TABLE public.gl_accounts DROP CONSTRAINT IF EXISTS gl_accounts_tax_flag_check;
ALTER TABLE public.gl_accounts ADD CONSTRAINT gl_accounts_tax_flag_check CHECK (tax_flag IS NULL OR tax_flag IN ('nkup', 'npnp'));

CREATE TABLE IF NOT EXISTS public.cit_settings (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year int NOT NULL,
  rate numeric(5,2) NOT NULL DEFAULT 19 CHECK (rate IN (9, 19)),
  method text NOT NULL DEFAULT 'monthly' CHECK (method IN ('monthly', 'quarterly', 'simplified')),
  simplified_tax numeric(15,2),
  loss_deduction numeric(15,2) NOT NULL DEFAULT 0,
  estonian boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, year)
);

CREATE TABLE IF NOT EXISTS public.cit_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year int NOT NULL,
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  kind text NOT NULL CHECK (kind IN ('nkup', 'npnp', 'kup', 'przychod', 'darowizna')),
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cit_adjustments_company ON public.cit_adjustments(company_id, year);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cit_settings', 'cit_adjustments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

COMMIT;
