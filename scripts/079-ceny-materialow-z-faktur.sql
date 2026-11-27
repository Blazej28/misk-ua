-- 079: Ceny materiałów z faktur zakupowych (KSeF) w zakładce „Zużycie materiałów” (firmy z kalkulacją cen).
--   costing_material_purchases: pozycje faktur z materiałami (cena netto za jednostkę, odnośnik do faktury)
--   costing_purchase_scans: które faktury już przejrzano (żeby nie czytać XML ponownie)
--   costing_materials.purchase_key: produkt z faktury, z którego materiał bierze cenę
-- Można uruchomić wielokrotnie. Wycofanie: 079-ceny-materialow-z-faktur-ROLLBACK.sql
BEGIN;
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS purchase_key text;
CREATE INDEX IF NOT EXISTS costing_materials_purchase_key_idx ON public.costing_materials(company_id, purchase_key);

CREATE TABLE IF NOT EXISTS public.costing_material_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  ksef_invoice_id uuid NOT NULL,
  line_no integer NOT NULL,
  invoice_number text,
  seller_name text,
  issue_date date,
  line_name text NOT NULL,
  purchase_key text NOT NULL,
  unit text,
  quantity numeric(14,4),
  unit_net numeric(14,4) NOT NULL,
  package_qty numeric(12,4) NOT NULL DEFAULT 1,
  package_unit text NOT NULL DEFAULT 'szt.',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ksef_invoice_id, line_no)
);
CREATE INDEX IF NOT EXISTS costing_material_purchases_key_idx ON public.costing_material_purchases(company_id, purchase_key);

CREATE TABLE IF NOT EXISTS public.costing_purchase_scans (
  ksef_invoice_id uuid PRIMARY KEY,
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  material_lines integer NOT NULL DEFAULT 0,
  scanned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS costing_purchase_scans_company_idx ON public.costing_purchase_scans(company_id);

ALTER TABLE public.costing_material_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.costing_purchase_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.costing_material_purchases, public.costing_purchase_scans FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on costing_material_purchases" ON public.costing_material_purchases;
CREATE POLICY "Service role full access on costing_material_purchases" ON public.costing_material_purchases FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on costing_purchase_scans" ON public.costing_purchase_scans;
CREATE POLICY "Service role full access on costing_purchase_scans" ON public.costing_purchase_scans FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMIT;
