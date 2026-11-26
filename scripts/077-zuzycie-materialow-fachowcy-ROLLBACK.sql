-- Wycofanie 077: usuwa zestawy i materiały pomocnicze, przypisanie zestawów i propozycje robocizny w cenniku.
-- Robocizna tarasu (propozycja AI z 077, jeśli nie zatwierdzona) wraca do pustej.
BEGIN;
UPDATE public.invoice_products
SET cost_labor = NULL, cost_aux_material = NULL, cost_base_material = NULL
WHERE cost_labor_proposal = true
  AND name = 'Ułożenie płyt gresowych gr. 2cm na podstawkach systemowych - tarasy - płytka szara XXX, wym. 60 cm x 60 cm';
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS kit_id;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS cost_labor_proposal;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS cost_labor_note;
DROP TABLE IF EXISTS public.costing_kit_items;
DROP TABLE IF EXISTS public.costing_kits;
DROP TABLE IF EXISTS public.costing_materials;
COMMIT;
