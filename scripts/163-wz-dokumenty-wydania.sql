-- 163 (MiSK Україна): видаткові накладні (doc_kind = delivery, numeracja ВН/n/rok) w tabeli ofert (sales_offers) – te same pozycje, odbiorca i wydruk co oferta.
--   doc_kind  – offer (oferta, OF/n/rok) | delivery (видаткова накладна, ВН/n/rok) | order (zamówienie; używa tylko wersja SK)
--   source_id – dokument, z którego powstała накладна (np. oferta)
--   invoice_id (już jest) – rachunek wystawiony z накладної; jeden rachunek może mieć wiele накладних
-- Numeracja osobno dla każdego rodzaju. Nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Wycofanie: 163-wz-dokumenty-wydania-ROLLBACK.sql (kasuje видаткові накладні).
BEGIN;
ALTER TABLE public.sales_offers ADD COLUMN IF NOT EXISTS doc_kind text NOT NULL DEFAULT 'offer';
ALTER TABLE public.sales_offers DROP CONSTRAINT IF EXISTS sales_offers_doc_kind_check;
ALTER TABLE public.sales_offers ADD CONSTRAINT sales_offers_doc_kind_check CHECK (doc_kind IN ('offer', 'order', 'delivery'));
ALTER TABLE public.sales_offers ADD COLUMN IF NOT EXISTS source_id uuid REFERENCES public.sales_offers(id) ON DELETE SET NULL;
DROP INDEX IF EXISTS public.uq_sales_offers_number;
CREATE UNIQUE INDEX uq_sales_offers_number ON public.sales_offers USING btree (company_id, doc_kind, number_year, number_seq);
CREATE INDEX IF NOT EXISTS idx_sales_offers_kind ON public.sales_offers USING btree (company_id, doc_kind, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_offers_invoice ON public.sales_offers USING btree (invoice_id) WHERE invoice_id IS NOT NULL;
COMMIT;
NOTIFY pgrst, 'reload schema';
