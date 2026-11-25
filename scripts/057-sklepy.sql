-- 057: Sklepy (słownik firmy, jak Zakresy): skąd był zakup, np. BAT, Castorama, Allegro.
--   invoice_stores: lista sklepów firmy, edytowana w Ustawieniach programu
--   ksef_imported_invoices.store_id: sklep faktury zakupowej
-- Można uruchomić wielokrotnie. Wycofanie: 057-sklepy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.invoice_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  color text NOT NULL DEFAULT 'slate',
  sort_order int NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_stores_name ON public.invoice_stores(company_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_invoice_stores_company ON public.invoice_stores(company_id, sort_order);
ALTER TABLE public.invoice_stores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_stores FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on invoice_stores" ON public.invoice_stores;
CREATE POLICY "Service role full access on invoice_stores"
  ON public.invoice_stores FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.invoice_stores(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_store ON public.ksef_imported_invoices(store_id) WHERE store_id IS NOT NULL;

COMMIT;
