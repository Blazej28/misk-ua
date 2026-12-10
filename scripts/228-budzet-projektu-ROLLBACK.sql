-- Wycofanie 228 (UA): usuwa pozycje budżetów projektów i kolumny planu sprzedaży. Faktury i koszty zostają bez zmian.
BEGIN;
DROP TABLE IF EXISTS public.project_budget_lines;
ALTER TABLE public.projects DROP COLUMN IF EXISTS budget_offer_id;
ALTER TABLE public.projects DROP COLUMN IF EXISTS budget_revenue;
COMMIT;
