-- 078: Oferta z zapytania: zapamiętane sformułowania klientów przypisane do pozycji cennika (synonimy).
--   Zaakceptowane dopasowanie punktu zapytania zapisuje się tutaj; następne zapytanie z tym samym
--   sformułowaniem trafia od razu w tę pozycję. Synonimy dopisujemy do istniejących pozycji cennika (bez nowych pozycji).
-- Można uruchomić wielokrotnie. Wycofanie: 078-synonimy-pozycji-ofert-ROLLBACK.sql
BEGIN;
CREATE TABLE IF NOT EXISTS public.offer_item_synonyms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.invoice_products(id) ON DELETE CASCADE,
  phrase text NOT NULL,
  phrase_norm text NOT NULL,
  uses integer NOT NULL DEFAULT 1,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, phrase_norm)
);
CREATE INDEX IF NOT EXISTS offer_item_synonyms_product_idx ON public.offer_item_synonyms(product_id);
ALTER TABLE public.offer_item_synonyms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offer_item_synonyms FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on offer_item_synonyms" ON public.offer_item_synonyms;
CREATE POLICY "Service role full access on offer_item_synonyms" ON public.offer_item_synonyms FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMIT;
