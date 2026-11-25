-- Wycofanie 061: usuwa tabelę ofert oraz kategorię i opis z cennika (pozycje cennika i faktury zostają).
BEGIN;
DROP TABLE IF EXISTS public.sales_offers;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS description;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS category;
COMMIT;
