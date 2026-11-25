-- 061: Cennik usług i oferty.
--   invoice_products.category / description: kategoria (np. „Łazienka”, „Malowanie”) i opis pozycji cennika
--   sales_offers: oferty dla klientów z pozycjami z cennika (pozycje w kolumnie items jako JSON)
-- Można uruchomić wielokrotnie. Wycofanie: 061-cennik-uslug-oferty-ROLLBACK.sql
BEGIN;

ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS description text;

CREATE TABLE IF NOT EXISTS public.sales_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number text NOT NULL,
  number_seq int NOT NULL,
  number_year int NOT NULL,
  title text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected')),
  issue_date date NOT NULL DEFAULT CURRENT_DATE,
  valid_until date,
  buyer_name text,
  buyer_nip text,
  buyer_address text,
  buyer_postal_code text,
  buyer_city text,
  buyer_email text,
  buyer_phone text,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  currency text NOT NULL DEFAULT 'PLN',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  net_total numeric(15,2) NOT NULL DEFAULT 0,
  vat_total numeric(15,2) NOT NULL DEFAULT 0,
  gross_total numeric(15,2) NOT NULL DEFAULT 0,
  notes text,
  invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE SET NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_offers_number ON public.sales_offers(company_id, number_year, number_seq);
CREATE INDEX IF NOT EXISTS idx_sales_offers_company ON public.sales_offers(company_id, issue_date DESC);
ALTER TABLE public.sales_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_offers FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on sales_offers" ON public.sales_offers;
CREATE POLICY "Service role full access on sales_offers"
  ON public.sales_offers FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
