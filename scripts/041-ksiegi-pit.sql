-- 041: Księgi podatkowe JDG (KPiR i ewidencja przychodów) oraz ustawienia zaliczek PIT
--   pit_settings: ustawienia na rok (ZUS właściciela, okres zaliczek, udział w spółce, strata, remanent, dane do JPK)
--   kpir_entries: zapisy ręczne księgowej w KPiR / ewidencji przychodów
--   kpir_overrides: wyłączenie zapisu z księgi albo stawka ryczałtu dla zapisu z dokumentu
--   kpir_inventories: spisy z natury sporządzone w ciągu roku
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 041-ksiegi-pit-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.pit_settings (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  zus_variant text NOT NULL DEFAULT 'duzy' CHECK (zus_variant IN ('duzy', 'preferencyjny', 'ulga_na_start', 'brak')),
  zus_sickness boolean NOT NULL DEFAULT false,
  zus_base_override numeric(12,2),
  zus_accident_rate numeric(5,2),
  zus_deduct boolean NOT NULL DEFAULT true,
  settlement_period text NOT NULL DEFAULT 'monthly' CHECK (settlement_period IN ('monthly', 'quarterly')),
  income_share numeric(5,2) NOT NULL DEFAULT 100 CHECK (income_share > 0 AND income_share <= 100),
  loss_deduction numeric(15,2) NOT NULL DEFAULT 0 CHECK (loss_deduction >= 0),
  ryczalt_default_rate numeric(5,2),
  kasowy_pit boolean NOT NULL DEFAULT false,
  inventory_start numeric(15,2),
  inventory_end numeric(15,2),
  owner_first_name text,
  owner_last_name text,
  owner_birth_date date,
  tax_office_code text CHECK (tax_office_code IS NULL OR tax_office_code ~ '^\d{4}$'),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, year)
);

CREATE TABLE IF NOT EXISTS public.kpir_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  doc_number text NOT NULL CHECK (length(btrim(doc_number)) > 0),
  ksef_number text,
  counterparty_nip text,
  counterparty_country text,
  counterparty_name text,
  counterparty_address text,
  description text NOT NULL,
  k7 numeric(15,2) NOT NULL DEFAULT 0,
  k8 numeric(15,2) NOT NULL DEFAULT 0,
  k10 numeric(15,2) NOT NULL DEFAULT 0,
  k11 numeric(15,2) NOT NULL DEFAULT 0,
  k12 numeric(15,2) NOT NULL DEFAULT 0,
  k13 numeric(15,2) NOT NULL DEFAULT 0,
  k15 numeric(15,2) NOT NULL DEFAULT 0,
  k16 numeric(15,2) NOT NULL DEFAULT 0,
  k16_desc text,
  notes text,
  ryczalt_rate numeric(5,2),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kpir_entries_company_date ON public.kpir_entries(company_id, entry_date);

CREATE TABLE IF NOT EXISTS public.kpir_overrides (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source_key text NOT NULL,
  excluded boolean NOT NULL DEFAULT false,
  ryczalt_rate numeric(5,2),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, source_key)
);

CREATE TABLE IF NOT EXISTS public.kpir_inventories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  inventory_date date NOT NULL,
  amount numeric(15,2) NOT NULL DEFAULT 0,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kpir_inventories_company ON public.kpir_inventories(company_id, inventory_date);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pit_settings', 'kpir_entries', 'kpir_overrides', 'kpir_inventories'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

COMMIT;
