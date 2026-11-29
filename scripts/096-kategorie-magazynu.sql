-- 096: Magazyn: własna lista kategorii firmy (dodawanie, zmiana nazwy, usuwanie, kolejność w Ustawieniach programu)
--   warehouse_categories: kategorie magazynu firmy w ustalonej kolejności. Pozycje magazynu trzymają nazwę kategorii
--   w warehouse_items.category (jak dotąd), więc pusta lista = domyślne kategorie wg branży.
-- Wymaga 082. Można uruchomić wielokrotnie. Wycofanie: 096-kategorie-magazynu-ROLLBACK.sql
BEGIN;
CREATE TABLE IF NOT EXISTS public.warehouse_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
ALTER TABLE public.warehouse_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.warehouse_categories FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on warehouse_categories" ON public.warehouse_categories;
CREATE POLICY "Service role full access on warehouse_categories" ON public.warehouse_categories FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMIT;
