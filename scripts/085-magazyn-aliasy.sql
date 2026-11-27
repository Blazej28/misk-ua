-- 085: Magazyn: ten sam produkt inaczej opisany na fakturach (inny kod / opis dostawcy)
--   warehouse_item_aliases: znormalizowana nazwa z faktury (item_key) → pozycja magazynu, do której ją dołączono.
--   Nowe dostawy z tym opisem trafiają od razu do tej pozycji.
-- Wymaga 082. Można uruchomić wielokrotnie. Wycofanie: 085-magazyn-aliasy-ROLLBACK.sql
BEGIN;
CREATE TABLE IF NOT EXISTS public.warehouse_item_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  item_id uuid NOT NULL REFERENCES public.warehouse_items(id) ON DELETE CASCADE,
  name text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, item_key)
);
CREATE INDEX IF NOT EXISTS warehouse_item_aliases_item_idx ON public.warehouse_item_aliases(item_id);
ALTER TABLE public.warehouse_item_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.warehouse_item_aliases FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on warehouse_item_aliases" ON public.warehouse_item_aliases;
CREATE POLICY "Service role full access on warehouse_item_aliases" ON public.warehouse_item_aliases FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMIT;
