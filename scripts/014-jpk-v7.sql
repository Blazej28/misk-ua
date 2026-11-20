-- ============================================================
-- 014: Rejestry VAT i JPK_V7M / JPK_V7K
--   invoice_settings – dane podatnika do JPK (okres, urząd, osoba fizyczna)
--   jpk_files – historia wygenerowanych plików (przeniesienie nadwyżki P_39)
-- Idempotentny.
-- ============================================================
ALTER TABLE public.invoice_settings
  ADD COLUMN IF NOT EXISTS jpk_period text NOT NULL DEFAULT 'M',
  ADD COLUMN IF NOT EXISTS jpk_tax_office text,
  ADD COLUMN IF NOT EXISTS jpk_taxpayer_kind text NOT NULL DEFAULT 'company',
  ADD COLUMN IF NOT EXISTS jpk_first_name text,
  ADD COLUMN IF NOT EXISTS jpk_last_name text,
  ADD COLUMN IF NOT EXISTS jpk_birth_date date,
  ADD COLUMN IF NOT EXISTS jpk_email text,
  ADD COLUMN IF NOT EXISTS jpk_phone text,
  ADD COLUMN IF NOT EXISTS jpk_tax_basis text NOT NULL DEFAULT 'sale';
DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.jpk_files (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      variant text NOT NULL CHECK (variant IN ('M', 'K')),
      year integer NOT NULL,
      month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
      purpose integer NOT NULL DEFAULT 1,
      has_declaration boolean NOT NULL DEFAULT false,
      tax_due numeric(14,2) NOT NULL DEFAULT 0,
      tax_deductible numeric(14,2) NOT NULL DEFAULT 0,
      to_pay integer NOT NULL DEFAULT 0,
      excess integer NOT NULL DEFAULT 0,
      carry_over integer NOT NULL DEFAULT 0,
      refund boolean NOT NULL DEFAULT false,
      sales_count integer NOT NULL DEFAULT 0,
      purchase_count integer NOT NULL DEFAULT 0,
      xml text NOT NULL,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;
CREATE INDEX IF NOT EXISTS idx_jpk_files_company ON public.jpk_files(company_id, year, month);
ALTER TABLE public.jpk_files ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'jpk_files' AND policyname = 'Service role full access on jpk_files') THEN
    CREATE POLICY "Service role full access on jpk_files" ON public.jpk_files FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;
