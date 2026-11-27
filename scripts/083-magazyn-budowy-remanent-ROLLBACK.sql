-- Wycofanie 083 (usuwa remanenty i automatyczne wydania z przypisań do budów)
BEGIN;
DROP TABLE IF EXISTS public.warehouse_stocktake_lines;
DROP TABLE IF EXISTS public.warehouse_stocktakes;
DELETE FROM public.warehouse_moves WHERE auto OR stocktake_id IS NOT NULL;
DROP INDEX IF EXISTS public.warehouse_moves_invoice_line_kind_key;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS stocktake_id;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS auto;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS project_id;
ALTER TABLE public.warehouse_moves ADD CONSTRAINT warehouse_moves_ksef_invoice_id_line_no_key UNIQUE (ksef_invoice_id, line_no);
-- kategoria „Na magazyn” zostaje (może być już przypisana do faktur); usuń ją ręcznie w ustawieniach kategorii
COMMIT;
