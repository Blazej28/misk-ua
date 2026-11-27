-- Wycofanie 081: usuwa powiązania produktów z faktur z materiałami, oczekujące ceny i ogólne grunty z 081 (nieużywane w zestawach).
BEGIN;
DELETE FROM public.costing_materials m WHERE m.note LIKE '%; 081' AND NOT EXISTS (SELECT 1 FROM public.costing_kit_items i WHERE i.material_id = m.id);
DROP TABLE IF EXISTS public.costing_purchase_links;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS pending_price;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS pending_ref;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS pending_note;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS pending_at;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS pending_invoice_id;
ALTER TABLE public.costing_materials DROP COLUMN IF EXISTS last_purchase_ref;
COMMIT;
