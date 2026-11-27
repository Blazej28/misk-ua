-- Wycofanie 079: usuwa materiały utworzone z faktur (source = 'faktura' i bez użycia w zestawach),
-- zakupy i znaczniki przejrzanych faktur. Materiały podpięte do faktur zostają z ostatnią ceną.
BEGIN;
DELETE FROM public.costing_materials m
WHERE m.source = 'faktura'
  AND NOT EXISTS (SELECT 1 FROM public.costing_kit_items i WHERE i.material_id = m.id);
DROP TABLE IF EXISTS public.costing_material_purchases;
DROP TABLE IF EXISTS public.costing_purchase_scans;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS purchase_key;
COMMIT;
