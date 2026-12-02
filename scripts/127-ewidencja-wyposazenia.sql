-- 127: Ewidencja wyposażenia (powyżej 1 500 zł) obok środków trwałych
--   fixed_assets.kind: nowy rodzaj 'wyp' (wyposażenie – bez amortyzacji, koszt idzie z faktury)
--   fixed_assets.ksef_line_no: pozycja faktury KSeF, z której przyjęto składnik
--   fixed_asset_skips: pozycje faktur, które księgowa odrzuciła jako propozycję („Pomiń”)
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 127-ewidencja-wyposazenia-ROLLBACK.sql
BEGIN;

ALTER TABLE public.fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_kind_check;
ALTER TABLE public.fixed_assets ADD CONSTRAINT fixed_assets_kind_check CHECK (kind IN ('st', 'wnip', 'wyp'));
ALTER TABLE public.fixed_assets ADD COLUMN IF NOT EXISTS ksef_line_no text;

CREATE TABLE IF NOT EXISTS public.fixed_asset_skips (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  ksef_invoice_id uuid NOT NULL REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  line_no text NOT NULL DEFAULT '',
  skipped_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, ksef_invoice_id, line_no)
);

ALTER TABLE public.fixed_asset_skips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fixed_asset_skips FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on fixed_asset_skips" ON public.fixed_asset_skips;
CREATE POLICY "Service role full access on fixed_asset_skips" ON public.fixed_asset_skips FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
