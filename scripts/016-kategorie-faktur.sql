-- 016: kategorie faktur zakupowych i kosztowych (edytowalne w ustawieniach firmy)
-- Tylko dodaje tabelę i kolumny. Można uruchomić wielokrotnie.

CREATE TABLE IF NOT EXISTS public.invoice_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  color text NOT NULL DEFAULT 'slate',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_categories_name ON public.invoice_categories(company_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_invoice_categories_company ON public.invoice_categories(company_id, sort_order);
ALTER TABLE public.invoice_categories ENABLE ROW LEVEL SECURITY;

-- Kategoria na fakturze zakupowej (pobranej z KSeF)
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.invoice_categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_category ON public.ksef_imported_invoices(category_id) WHERE category_id IS NOT NULL;

-- Domyślne kategorie zakłada się raz na firmę; po usunięciu przez klienta nie wracają
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS invoice_categories_seeded boolean NOT NULL DEFAULT false;
