-- Wycofanie 163: kasuje видаткові накладні i zamówienia (zostają tylko oferty) i przywraca dawny indeks numeru.
-- Rachunki wystawione z накладних zostają (w uwagach mają numery накладних).
BEGIN;
DELETE FROM public.sales_offers WHERE doc_kind <> 'offer';
DROP INDEX IF EXISTS public.idx_sales_offers_invoice;
DROP INDEX IF EXISTS public.idx_sales_offers_kind;
DROP INDEX IF EXISTS public.uq_sales_offers_number;
CREATE UNIQUE INDEX uq_sales_offers_number ON public.sales_offers USING btree (company_id, number_year, number_seq);
ALTER TABLE public.sales_offers DROP COLUMN IF EXISTS source_id;
ALTER TABLE public.sales_offers DROP CONSTRAINT IF EXISTS sales_offers_doc_kind_check;
ALTER TABLE public.sales_offers DROP COLUMN IF EXISTS doc_kind;
COMMIT;
NOTIFY pgrst, 'reload schema';
